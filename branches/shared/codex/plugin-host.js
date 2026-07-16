// Dynamic plugin loader — scans ~/.config/performance-mode-manager/plugins/*.js

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { pathToFileURL } from 'url';
import { validatePluginModule, MAX_PLUGIN_FILE_BYTES, MAX_PLUGINS } from './plugin-interface.js';
import { warn as logWarn } from '../log.js';

const DEFAULT_PLUGIN_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'plugins');

export class PluginHost {
  constructor({ pluginDir = DEFAULT_PLUGIN_DIR } = {}) {
    this.pluginDir = pluginDir;
    this.loaded = new Map();
  }

  async scanPluginFiles() {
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

  async loadPlugins() {
    const files = await this.scanPluginFiles();
    const activeFiles = new Set(files);
    for (const [name, entry] of this.loaded) {
      if (!activeFiles.has(entry.file)) this.loaded.delete(name);
    }
    const plugins = [];
    for (const file of files) {
      try {
        const stat = await fs.stat(file);
        if (stat.size > MAX_PLUGIN_FILE_BYTES) {
          logWarn(`Plugin ${file} exceeds size cap — skipped`);
          continue;
        }
        const mod = await import(pathToFileURL(file).href);
        const validation = validatePluginModule(mod.default ?? mod, path.basename(file));
        if (!validation.ok) {
          logWarn(`Plugin validation failed: ${validation.reason}`);
          continue;
        }
        const entry = {
          name: validation.name,
          version: validation.version,
          file,
          module: mod.default ?? mod,
        };
        this.loaded.set(validation.name, entry);
        plugins.push(entry);
      } catch (error) {
        logWarn(`Plugin load failed for ${file}: ${error.message}`);
      }
    }
    return plugins;
  }

  async pollAll(hostDeps = {}) {
    const results = [];
    for (const plugin of this.loaded.values()) {
      try {
        const data = await plugin.module.poll(hostDeps);
        results.push({
          name: plugin.name,
          version: plugin.version,
          data: data ?? null,
          error: null,
        });
      } catch (error) {
        results.push({
          name: plugin.name,
          version: plugin.version,
          data: null,
          error: error.message,
        });
      }
    }
    return results;
  }

  async cleanupAll() {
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