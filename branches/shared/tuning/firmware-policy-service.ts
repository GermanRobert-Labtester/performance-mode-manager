// Persisted per-category firmware update policies.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { isJsonObject, readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import {
  DEFAULT_FIRMWARE_POLICIES,
  FIRMWARE_POLICY_ACTIONS,
  FIRMWARE_CATEGORIES,
  type FirmwareCategory,
  type FirmwarePolicyAction,
} from '../monitoring/firmware-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const POLICY_FILE = path.join(CONFIG_DIR, 'firmware-policies.json');

export type FirmwarePolicies = Record<FirmwareCategory, FirmwarePolicyAction>;

function isCategory(value: unknown): value is FirmwareCategory {
  return typeof value === 'string' && FIRMWARE_CATEGORIES.some(category => category === value);
}

function isPolicyAction(value: unknown): value is FirmwarePolicyAction {
  return typeof value === 'string' && FIRMWARE_POLICY_ACTIONS.some(action => action === value);
}

export function loadFirmwarePolicies(): FirmwarePolicies {
  const stored = readJsonFileSync(readFileSync, POLICY_FILE, { policies: {} }, { label: 'firmware-policies' });
  const policies: FirmwarePolicies = { ...DEFAULT_FIRMWARE_POLICIES };
  const rows = isJsonObject(stored) && isJsonObject(stored.policies) ? stored.policies : {};
  for (const [category, action] of Object.entries(rows)) {
    if (isCategory(category) && isPolicyAction(action)) policies[category] = action;
  }
  return policies;
}

export async function saveFirmwarePolicies(policies: Readonly<FirmwarePolicies>): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(POLICY_FILE, JSON.stringify({ policies }, null, 2));
}

export class FirmwarePolicyService {
  getPolicies() {
    return loadFirmwarePolicies();
  }

  validatePolicy(category: unknown, action: unknown):
    | { readonly ok: false; readonly error: string }
    | { readonly ok: true; readonly category: FirmwareCategory; readonly action: FirmwarePolicyAction } {
    if (!isCategory(category)) {
      return { ok: false, error: 'Invalid firmware category' };
    }
    if (!isPolicyAction(action)) {
      return { ok: false, error: 'Invalid policy action' };
    }
    return { ok: true, category, action };
  }

  async setPolicy(category: unknown, action: unknown) {
    const validation = this.validatePolicy(category, action);
    if (validation.ok !== true) return { success: false, error: validation.error };
    const policies = loadFirmwarePolicies();
    policies[validation.category] = validation.action;
    await saveFirmwarePolicies(policies);
    return { success: true, policies };
  }
}

export default new FirmwarePolicyService();
