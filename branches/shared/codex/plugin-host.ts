// Dynamic plugin loader — scans ~/.config/performance-mode-manager/plugins/*.js

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import {
  validatePluginModule,
  preflightPluginSource,
  MAX_PLUGIN_FILE_BYTES,
  MAX_PLUGINS,
  type CodexPluginModule,
} from './plugin-interface.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';

const DEFAULT_PLUGIN_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'plugins');

export interface LoadedPlugin {
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly module: CodexPluginModule;
}

function importedPluginValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && 'default' in value) {
    return value.default;
  }
  return value;
}

function errorMessage(error: unknown): string {
  return sanitizeErrorMessage(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export class PluginHost {
  readonly pluginDir: string;
  readonly loaded: Map<string, LoadedPlugin>;
  readonly manifestFile: string;

  constructor({ pluginDir = DEFAULT_PLUGIN_DIR }: { readonly pluginDir?: string } = {}) {
    this.pluginDir = pluginDir;
    this.loaded = new Map();
    this.manifestFile = path.join(pluginDir, 'installed.json');
  }

  async scanPluginFiles(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.pluginDir);
      return entries
        .filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
        .slice(0, MAX_PLUGINS)
        .map(f => path.join(this.pluginDir, f));
    } catch {
      return [];
    }
  }

  /** Map basename → expected sha256 from install manifest (when present). */
  async expectedHashesByFile(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    try {
      const raw: unknown = JSON.parse(await fs.readFile(this.manifestFile, 'utf8'));
      if (!isRecord(raw) || !Array.isArray(raw.plugins)) return map;
      for (const row of raw.plugins) {
        if (!isRecord(row)) continue;
        if (typeof row.file !== 'string' || typeof row.sha256 !== 'string') continue;
        if (!/^[a-f0-9]{64}$/i.test(row.sha256)) continue;
        map.set(row.file, row.sha256.toLowerCase());
      }
    } catch {
      // No manifest yet — local/dev plugins without install records.
    }
    return map;
  }

  private async loadSinglePlugin(
    file: string,
    expectedHashes: Map<string, string>,
  ): Promise<LoadedPlugin | null> {
    const base = path.basename(file);
    const onDisk = await fs.readFile(file);
    if (onDisk.length > MAX_PLUGIN_FILE_BYTES) {
      logWarn(`Plugin ${file} exceeds size cap — skipped`);
      return null;
    }
    const expected = expectedHashes.get(base);
    if (expected) {
      const hash = crypto.createHash('sha256').update(onDisk).digest('hex');
      if (hash !== expected) {
        logWarn(`Plugin ${file} SHA-256 mismatch vs install manifest — skipped`);
        return null;
      }
    }
    const preflight = preflightPluginSource(onDisk.toString('utf8'), base);
    if (preflight.ok !== true) {
      logWarn(`Plugin preflight failed: ${preflight.reason}`);
      return null;
    }
    const imported: unknown = await import(`${pathToFileURL(file).href}?v=${onDisk.length}`);
    const validation = validatePluginModule(importedPluginValue(imported), base);
    if (validation.ok !== true) {
      logWarn(`Plugin validation failed: ${validation.reason}`);
      return null;
    }
    return {
      name: validation.name,
      version: validation.version,
      file,
      module: validation.plugin,
    };
  }

  async loadPlugins(): Promise<LoadedPlugin[]> {
    const files = await this.scanPluginFiles();
    const expectedHashes = await this.expectedHashesByFile();
    const activeFiles = new Set(files);
    for (const [name, entry] of this.loaded) {
      if (!activeFiles.has(entry.file)) this.loaded.delete(name);
    }
    const plugins: LoadedPlugin[] = [];
    for (const file of files) {
      try {
        const entry = await this.loadSinglePlugin(file, expectedHashes);
        if (!entry) continue;
        this.loaded.set(entry.name, entry);
        plugins.push(entry);
      } catch (error: unknown) {
        logWarn(`Plugin load failed for ${file}: ${errorMessage(error)}`);
      }
    }
    return plugins;
  }

  async pollAll(hostDeps: Readonly<Record<string, unknown>> = {}) {
    const results: Array<{
      name: string;
      version: string;
      data: unknown;
      error: string | null;
    }> = [];
    for (const plugin of this.loaded.values()) {
      try {
        const data = await plugin.module.poll(hostDeps);
        results.push({
          name: plugin.name,
          version: plugin.version,
          data: data ?? null,
          error: null,
        });
      } catch (error: unknown) {
        results.push({
          name: plugin.name,
          version: plugin.version,
          data: null,
          error: errorMessage(error),
        });
      }
    }
    return results;
  }

  async cleanupAll(): Promise<void> {
    for (const plugin of this.loaded.values()) {
      try {
        await plugin.module.cleanup?.();
      } catch {
        // best-effort
      }
    }
  }
}

export default new PluginHost();
