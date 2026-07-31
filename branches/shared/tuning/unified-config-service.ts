// Single source of truth: ~/.config/performance-mode-manager/config.json
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { isJsonObject, readJsonFileSync, type JsonValue } from '../safe-json.js';
import { readFileSync } from 'fs';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export interface UnifiedConfig {
  readonly version: number;
  readonly activeProfile: string;
  readonly workload: string;
  readonly ui: {
    readonly density: string;
    readonly highContrast: boolean;
    readonly distroTheme: string;
  };
  readonly optimizations: {
    readonly lastBootBaselineSec: number | null;
    readonly applied: readonly JsonValue[];
  };
}

export interface UnifiedConfigPatch {
  readonly activeProfile?: string;
  readonly workload?: string;
  readonly ui?: Partial<UnifiedConfig['ui']>;
  readonly optimizations?: Partial<UnifiedConfig['optimizations']>;
}

const DEFAULT_CONFIG: UnifiedConfig = Object.freeze({
  version: 1,
  activeProfile: 'balanced',
  workload: 'desktop',
  ui: { density: 'cozy', highContrast: false, distroTheme: 'fedora' },
  optimizations: { lastBootBaselineSec: null, applied: [] },
});

function loadConfig(): UnifiedConfig {
  const stored = readJsonFileSync(readFileSync, CONFIG_FILE, DEFAULT_CONFIG, { label: 'pmm-config' });
  const row = isJsonObject(stored) ? stored : {};
  const ui = isJsonObject(row.ui) ? row.ui : {};
  const optimizations = isJsonObject(row.optimizations) ? row.optimizations : {};
  const applied = Array.isArray(optimizations.applied)
    ? optimizations.applied.filter((value): value is JsonValue => value !== undefined)
    : DEFAULT_CONFIG.optimizations.applied;
  return {
    version: typeof row.version === 'number' && Number.isFinite(row.version) ? row.version : DEFAULT_CONFIG.version,
    activeProfile: typeof row.activeProfile === 'string' ? row.activeProfile : DEFAULT_CONFIG.activeProfile,
    workload: typeof row.workload === 'string' ? row.workload : DEFAULT_CONFIG.workload,
    ui: {
      density: typeof ui.density === 'string' ? ui.density : DEFAULT_CONFIG.ui.density,
      highContrast: typeof ui.highContrast === 'boolean' ? ui.highContrast : DEFAULT_CONFIG.ui.highContrast,
      distroTheme: typeof ui.distroTheme === 'string' ? ui.distroTheme : DEFAULT_CONFIG.ui.distroTheme,
    },
    optimizations: {
      lastBootBaselineSec: typeof optimizations.lastBootBaselineSec === 'number'
        && Number.isFinite(optimizations.lastBootBaselineSec)
        ? optimizations.lastBootBaselineSec
        : null,
      applied,
    },
  };
}

export class UnifiedConfigService {
  getConfig() {
    return loadConfig();
  }

  async saveConfig(patch: UnifiedConfigPatch = {}) {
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
