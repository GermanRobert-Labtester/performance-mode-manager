// Single source of truth: ~/.config/performance-mode-manager/config.json
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import { PROFILES } from './core-profiles.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const PROFILES_DIR = path.join(CONFIG_DIR, 'profiles');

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

  async setActiveProfile(profileKey) {
    if (!PROFILES[profileKey] && profileKey !== 'audio-production') {
      return { success: false, error: 'Unknown profile' };
    }
    const config = await this.saveConfig({ activeProfile: profileKey });
    return { success: true, config };
  }

  async exportProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) return { success: false, error: 'Unknown profile' };
    await fs.mkdir(PROFILES_DIR, { recursive: true });
    const filePath = path.join(PROFILES_DIR, `${profileKey}.json`);
    await fs.writeFile(filePath, JSON.stringify({ key: profileKey, ...profile }, null, 2));
    return { success: true, path: filePath };
  }

  listBuiltinProfiles() {
    return Object.entries(PROFILES).map(([key, profile]) => ({
      key,
      name: profile.name,
      icon: profile.icon,
      description: profile.description,
    }));
  }
}

export default new UnifiedConfigService();