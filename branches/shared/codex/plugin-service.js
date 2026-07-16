// Plugin repository fetch, install, remove — capability-scoped ESM plugins.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import { execFileAsync } from '../exec.js';
import { validatePluginModule, MAX_PLUGIN_FILE_BYTES, PLUGIN_ABI_VERSION } from './plugin-interface.js';
import { parsePluginCatalog, DEFAULT_CATALOG_URL, filterCatalogPlugins } from './plugin-catalog.js';
import { warn as logWarn } from '../log.js';

const PLUGIN_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'plugins');
const INSTALLED_MANIFEST = path.join(PLUGIN_DIR, 'installed.json');

export const PLUGIN_CAPABILITIES = Object.freeze(['read-only', 'monitoring', 'diagnostics']);

export class PluginService {
  constructor({ pluginDir = PLUGIN_DIR, catalogUrl = DEFAULT_CATALOG_URL } = {}) {
    this.pluginDir = pluginDir;
    this.catalogUrl = catalogUrl;
  }

  async ensureDir() {
    await fs.mkdir(this.pluginDir, { recursive: true });
  }

  async listInstalled() {
    await this.ensureDir();
    try {
      const data = JSON.parse(await fs.readFile(INSTALLED_MANIFEST, 'utf8'));
      return data.plugins ?? [];
    } catch {
      const files = await fs.readdir(this.pluginDir).catch(() => []);
      return files.filter(f => f.endsWith('.js')).map(f => ({ id: f.replace(/\.js$/, ''), file: f }));
    }
  }

  async fetchCatalog({ query = '', distro = 'fedora' } = {}) {
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', this.catalogUrl], { timeout: 15_000 });
      const catalog = parsePluginCatalog(stdout);
      return { ...catalog, plugins: filterCatalogPlugins(catalog, { query, distro }) };
    } catch (error) {
      return { plugins: [], error: error.message, offline: true };
    }
  }

  sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  validateCapabilities(requested = [], allowed = PLUGIN_CAPABILITIES) {
    const bad = requested.filter(c => !allowed.includes(c));
    return { ok: bad.length === 0, rejected: bad };
  }

  async validateInstalledFile(dest, fileName) {
    try {
      const mod = await import(`${pathToFileURL(dest).href}?v=${Date.now()}`);
      const validation = validatePluginModule(mod.default ?? mod, fileName);
      if (!validation.ok) {
        await fs.unlink(dest).catch(() => {});
        return { ok: false, error: validation.reason };
      }
      return { ok: true, validation };
    } catch (error) {
      await fs.unlink(dest).catch(() => {});
      return { ok: false, error: error.message };
    }
  }

  async installFromUrl({ id, url, sha256, capabilities = ['read-only'] }) {
    const capCheck = this.validateCapabilities(capabilities);
    if (!capCheck.ok) return { success: false, error: `Unknown capabilities: ${capCheck.rejected.join(', ')}` };
    const safeUrl = String(url ?? '').trim();
    if (!/^https:\/\//i.test(safeUrl)) return { success: false, error: 'HTTPS URL required' };
    // Integrity is mandatory — optional hashes previously allowed arbitrary remote JS into the main process.
    const expectedHash = typeof sha256 === 'string' && /^[a-f0-9]{64}$/i.test(sha256) ? sha256.toLowerCase() : null;
    if (!expectedHash) {
      return { success: false, error: 'SHA-256 integrity hash is required for remote plugin install' };
    }

    await this.ensureDir();
    try {
      const { stdout } = await execFileAsync('curl', ['-fsSL', safeUrl], { timeout: 30_000, maxBuffer: MAX_PLUGIN_FILE_BYTES });
      const body = Buffer.from(stdout, 'utf8');
      if (body.length > MAX_PLUGIN_FILE_BYTES) return { success: false, error: 'Plugin exceeds size cap' };
      const hash = this.sha256(body);
      if (hash !== expectedHash) return { success: false, error: 'SHA-256 mismatch' };

      const fileName = `${id.replace(/[^\w.-]/g, '_')}.js`;
      const dest = path.join(this.pluginDir, fileName);
      await fs.writeFile(dest, body);
      const checked = await this.validateInstalledFile(dest, fileName);
      if (!checked.ok) return { success: false, error: checked.error };

      const installed = await this.listInstalled();
      const entry = { id, file: fileName, url, sha256: hash, capabilities, installedAt: Date.now(), abi: PLUGIN_ABI_VERSION };
      const next = installed.filter(p => p.id !== id).concat(entry);
      await fs.writeFile(INSTALLED_MANIFEST, JSON.stringify({ plugins: next }, null, 2));
      return { success: true, id, file: fileName, sha256: hash };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async removePlugin(id) {
    const installed = await this.listInstalled();
    const entry = installed.find(p => p.id === id);
    if (!entry) return { success: false, error: 'Not installed' };
    try {
      await fs.unlink(path.join(this.pluginDir, entry.file)).catch(() => {});
      const next = installed.filter(p => p.id !== id);
      await fs.writeFile(INSTALLED_MANIFEST, JSON.stringify({ plugins: next }, null, 2));
      return { success: true, id };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async installFromBundle(bundleText, meta = {}) {
    if (Buffer.byteLength(bundleText, 'utf8') > MAX_PLUGIN_FILE_BYTES) {
      return { success: false, error: 'Bundle too large' };
    }
    await this.ensureDir();
    const id = meta.id ?? `plugin-${Date.now()}`;
    const fileName = `${id.replace(/[^\w.-]/g, '_')}.js`;
    const dest = path.join(this.pluginDir, fileName);
    await fs.writeFile(dest, bundleText);
    const checked = await this.validateInstalledFile(dest, fileName);
    if (!checked.ok) return { success: false, error: checked.error };
    logWarn(`Installed plugin bundle ${id} (local)`);
    return { success: true, id, file: fileName };
  }
}

export default new PluginService();