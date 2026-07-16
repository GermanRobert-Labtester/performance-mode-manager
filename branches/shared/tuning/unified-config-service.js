// Single source of truth: ~/.config/performance-mode-manager/config.json
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  activeProfile: 'balanced',
  workload: 'desktop',
  ui: { density: 'cozy', highContrast: false, distroTheme: 'fedora' },
  optimizations: { lastBootBaselineSec: null, applied: [] },
});

function loadConfig() {
  return readJsonFileSync(readFileSync, CONFIG_FILE, { ...DEFAULT_CONFIG }, { label: 'pmm-config' });
}

export class UnifiedConfigService {
  getConfig() {
    return loadConfig();
  }

  async saveConfig(patch = {}) {
    const current = loadConfig();
    const next = {
      ...current,
      ...patch,
      ui: { ...current.ui, ...(patch.ui ?? {}) },
      optimizations: { ...current.optimizations, ...(patch.optimizations ?? {}) },
    };
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(CONFIG_FILE, JSON.stringify(next, null, 2));
    return next;
  }

}

export default new UnifiedConfigService();