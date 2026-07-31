// Plugin repository fetch, install, remove — capability-scoped ESM plugins.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import { execFileAsync } from '../exec.js';
import {
  validatePluginModule,
  preflightPluginSource,
  MAX_PLUGIN_FILE_BYTES,
  PLUGIN_ABI_VERSION,
} from './plugin-interface.js';
import {
  parsePluginCatalog,
  DEFAULT_CATALOG_URL,
  filterCatalogPlugins,
  type CatalogPlugin,
} from './plugin-catalog.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { unlinkBestEffort } from '../fs-best-effort.js';
import { assertSafePluginUrl } from './plugin-url-safety.js';

const PLUGIN_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'plugins');

export type PluginCapability = 'read-only' | 'monitoring' | 'diagnostics';
export const PLUGIN_CAPABILITIES: readonly PluginCapability[] = Object.freeze(['read-only', 'monitoring', 'diagnostics']);

export interface InstalledPlugin {
  readonly id: string;
  readonly file: string;
  readonly url?: string;
  readonly sha256?: string;
  readonly capabilities?: readonly PluginCapability[];
  readonly installedAt?: number;
  readonly abi?: number;
}

export interface PluginInstallRequest {
  readonly id: string;
  readonly url: string;
  readonly sha256?: string;
  readonly capabilities?: readonly string[];
}

export { assertSafePluginUrl } from './plugin-url-safety.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

function isPluginCapability(value: unknown): value is PluginCapability {
  return value === 'read-only' || value === 'monitoring' || value === 'diagnostics';
}

function optionalStringField(row: Record<string, unknown>, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

function optionalNumberField(row: Record<string, unknown>, key: string): number | undefined {
  const value = row[key];
  return typeof value === 'number' ? value : undefined;
}

function normalizePluginRow(row: unknown): InstalledPlugin | null {
  if (!isRecord(row) || typeof row.id !== 'string' || typeof row.file !== 'string') return null;
  const capabilities = Array.isArray(row.capabilities)
    ? row.capabilities.filter(isPluginCapability)
    : undefined;
  return {
    id: row.id,
    file: row.file,
    ...(optionalStringField(row, 'url') ? { url: optionalStringField(row, 'url') } : {}),
    ...(optionalStringField(row, 'sha256') ? { sha256: optionalStringField(row, 'sha256') } : {}),
    ...(capabilities ? { capabilities } : {}),
    ...(optionalNumberField(row, 'installedAt') != null
      ? { installedAt: optionalNumberField(row, 'installedAt') }
      : {}),
    ...(optionalNumberField(row, 'abi') != null ? { abi: optionalNumberField(row, 'abi') } : {}),
  };
}

function normalizeInstalledPlugins(value: unknown): InstalledPlugin[] {
  if (!isRecord(value) || !Array.isArray(value.plugins)) return [];
  const plugins: InstalledPlugin[] = [];
  for (const row of value.plugins) {
    const plugin = normalizePluginRow(row);
    if (plugin) plugins.push(plugin);
  }
  return plugins;
}

type ValidateFileResult =
  | { readonly ok: true; readonly validation: { ok: true; name: string; version: string }; readonly sha256: string }
  | { readonly ok: false; readonly error: string };

type InstallResult =
  | { readonly success: true; readonly id: string; readonly file: string; readonly sha256: string }
  | { readonly success: false; readonly error: string };

export class PluginService {
  readonly pluginDir: string;
  readonly catalogUrl: string;
  readonly manifestFile: string;

  constructor({ pluginDir = PLUGIN_DIR, catalogUrl = DEFAULT_CATALOG_URL }: {
    readonly pluginDir?: string;
    readonly catalogUrl?: string;
  } = {}) {
    this.pluginDir = pluginDir;
    this.catalogUrl = catalogUrl;
    this.manifestFile = path.join(pluginDir, 'installed.json');
  }

  async ensureDir(): Promise<void> {
    await fs.mkdir(this.pluginDir, { recursive: true });
  }

  async listInstalled(): Promise<InstalledPlugin[]> {
    await this.ensureDir();
    try {
      const data: unknown = JSON.parse(await fs.readFile(this.manifestFile, 'utf8'));
      return normalizeInstalledPlugins(data);
    } catch {
      // Fail closed: never treat loose *.js files as installed plugins without
      // a signed/hashed manifest entry (drops TOCTOU + drive-by drop risk).
      return [];
    }
  }

  async fetchCatalog({ query = '', distro = 'fedora' }: {
    readonly query?: string;
    readonly distro?: string;
  } = {}): Promise<{
    readonly plugins: CatalogPlugin[];
    readonly updatedAt?: string | number | null;
    readonly error?: string;
    readonly offline?: boolean;
  }> {
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', this.catalogUrl], { timeout: 15_000 });
      const catalog = parsePluginCatalog(stdout);
      return { ...catalog, plugins: filterCatalogPlugins(catalog, { query, distro }) };
    } catch (error: unknown) {
      return { plugins: [], error: errorMessage(error), offline: true };
    }
  }

  sha256(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  validateCapabilities(requested: readonly string[] = [], allowed: readonly string[] = PLUGIN_CAPABILITIES) {
    const bad = requested.filter(capability => !allowed.includes(capability));
    return { ok: bad.length === 0, rejected: bad };
  }

  private async failInstalledFile(dest: string, error: string): Promise<ValidateFileResult> {
    await unlinkBestEffort(dest);
    return { ok: false, error };
  }

  private async checkInstalledBytes(
    dest: string,
    fileName: string,
    onDisk: Buffer,
    expectedSha256: string | null,
  ): Promise<ValidateFileResult> {
    if (onDisk.length > MAX_PLUGIN_FILE_BYTES) {
      return this.failInstalledFile(dest, 'Plugin exceeds size cap');
    }
    const hash = this.sha256(onDisk);
    if (expectedSha256 && hash !== expectedSha256.toLowerCase()) {
      return this.failInstalledFile(dest, 'SHA-256 mismatch on disk (file changed after download)');
    }
    const preflight = preflightPluginSource(onDisk.toString('utf8'), fileName);
    if (preflight.ok !== true) {
      return this.failInstalledFile(dest, preflight.reason);
    }
    const mod = await import(`${pathToFileURL(dest).href}?v=${Date.now()}`);
    const validation = validatePluginModule(mod.default ?? mod, fileName);
    if (validation.ok !== true) {
      return this.failInstalledFile(dest, validation.reason);
    }
    return { ok: true, validation, sha256: hash };
  }

  /**
   * Re-read bytes from disk, re-verify integrity, static-preflight, then import.
   * Closes TOCTOU between write and load; never imports before preflight.
   */
  async validateInstalledFile(
    dest: string,
    fileName: string,
    { expectedSha256 = null }: { readonly expectedSha256?: string | null } = {},
  ): Promise<ValidateFileResult> {
    try {
      const onDisk = await fs.readFile(dest);
      return await this.checkInstalledBytes(dest, fileName, onDisk, expectedSha256);
    } catch (error: unknown) {
      return this.failInstalledFile(dest, errorMessage(error));
    }
  }

  /** Block SSRF-ish HTTPS URLs (userinfo, literals to loopback/link-local/private). */
  assertSafePluginUrl(url: string): string | null {
    return assertSafePluginUrl(url);
  }

  private prepareInstall(request: PluginInstallRequest): InstallResult | {
    readonly ready: true;
    readonly id: string;
    readonly safeUrl: string;
    readonly expectedHash: string;
    readonly normalizedCapabilities: PluginCapability[];
  } {
    const { id, url, sha256, capabilities = ['read-only'] } = request;
    if (!/^[\w.-]{1,64}$/.test(id)) return { success: false, error: 'Invalid plugin id' };
    const capCheck = this.validateCapabilities(capabilities);
    if (!capCheck.ok) return { success: false, error: `Unknown capabilities: ${capCheck.rejected.join(', ')}` };
    const safeUrl = this.assertSafePluginUrl(String(url ?? ''));
    if (!safeUrl) return { success: false, error: 'HTTPS URL required (public host only, no credentials)' };
    const expectedHash = typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256) ? sha256.toLowerCase() : null;
    if (!expectedHash) {
      return { success: false, error: 'SHA-256 integrity hash is required for remote plugin install' };
    }
    return {
      ready: true,
      id,
      safeUrl,
      expectedHash,
      normalizedCapabilities: capabilities.filter(isPluginCapability),
    };
  }

  private async downloadPluginBody(safeUrl: string, expectedHash: string, id: string): Promise<
    | { readonly ok: true; readonly body: Buffer; readonly hash: string }
    | { readonly ok: false; readonly error: string }
  > {
    const { stdout } = await execFileAsync(
      'curl',
      ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '3', '--', safeUrl],
      { timeout: 30_000, maxBuffer: MAX_PLUGIN_FILE_BYTES },
    );
    const body = Buffer.from(stdout, 'utf8');
    if (body.length > MAX_PLUGIN_FILE_BYTES) return { ok: false, error: 'Plugin exceeds size cap' };
    const hash = this.sha256(body);
    if (hash !== expectedHash) return { ok: false, error: 'SHA-256 mismatch' };
    const preflight = preflightPluginSource(body.toString('utf8'), id);
    if (preflight.ok !== true) return { ok: false, error: preflight.reason };
    return { ok: true, body, hash };
  }

  async installFromUrl(request: PluginInstallRequest): Promise<InstallResult> {
    const prepared = this.prepareInstall(request);
    if (!('ready' in prepared)) return prepared;

    const { id, safeUrl, expectedHash, normalizedCapabilities } = prepared;
    await this.ensureDir();
    try {
      const downloaded = await this.downloadPluginBody(safeUrl, expectedHash, id);
      if (!downloaded.ok) {
        return { success: false, error: 'error' in downloaded ? downloaded.error : 'Download failed' };
      }

      const fileName = `${id.replace(/[^\w.-]/g, '_')}.js`;
      const dest = path.join(this.pluginDir, fileName);
      await fs.writeFile(dest, downloaded.body, { mode: 0o600 });
      const checked = await this.validateInstalledFile(dest, fileName, { expectedSha256: expectedHash });
      if (!checked.ok) {
        return { success: false, error: 'error' in checked ? checked.error : 'Validation failed' };
      }

      const installed = await this.listInstalled();
      const entry: InstalledPlugin = {
        id,
        file: fileName,
        url: safeUrl,
        sha256: downloaded.hash,
        capabilities: normalizedCapabilities,
        installedAt: Date.now(),
        abi: PLUGIN_ABI_VERSION,
      };
      const next = installed.filter(p => p.id !== id).concat(entry);
      await fs.writeFile(this.manifestFile, JSON.stringify({ plugins: next }, null, 2), { mode: 0o600 });
      return { success: true, id, file: fileName, sha256: downloaded.hash };
    } catch (error: unknown) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async removePlugin(id: string) {
    const installed = await this.listInstalled();
    const entry = installed.find(p => p.id === id);
    if (!entry) return { success: false, error: 'Not installed' };
    try {
      await fs.unlink(path.join(this.pluginDir, entry.file)).catch(() => {});
      const next = installed.filter(p => p.id !== id);
      await fs.writeFile(this.manifestFile, JSON.stringify({ plugins: next }, null, 2));
      return { success: true, id };
    } catch (error: unknown) {
      return { success: false, error: errorMessage(error) };
    }
  }

  async installFromBundle(bundleText: string, meta: { readonly id?: string } = {}) {
    if (Buffer.byteLength(bundleText, 'utf8') > MAX_PLUGIN_FILE_BYTES) {
      return { success: false, error: 'Bundle too large' };
    }
    const preflight = preflightPluginSource(bundleText, meta.id ?? 'bundle');
    if (preflight.ok !== true) return { success: false, error: preflight.reason };
    await this.ensureDir();
    const id = meta.id ?? `plugin-${Date.now()}`;
    if (!/^[\w.-]{1,64}$/.test(id)) return { success: false, error: 'Invalid plugin id' };
    const fileName = `${id.replace(/[^\w.-]/g, '_')}.js`;
    const dest = path.join(this.pluginDir, fileName);
    const hash = this.sha256(Buffer.from(bundleText, 'utf8'));
    await fs.writeFile(dest, bundleText, { mode: 0o600 });
    const checked = await this.validateInstalledFile(dest, fileName, { expectedSha256: hash });
    if (!checked.ok) {
      return { success: false, error: 'error' in checked ? checked.error : 'Validation failed' };
    }
    logWarn(`Installed plugin bundle ${id} (local)`);
    return { success: true, id, file: fileName, sha256: hash };
  }
}

export default new PluginService();
