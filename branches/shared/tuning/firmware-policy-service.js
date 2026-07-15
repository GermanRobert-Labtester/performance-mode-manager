// Persisted per-category firmware update policies.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import {
  DEFAULT_FIRMWARE_POLICIES,
  FIRMWARE_POLICY_ACTIONS,
  FIRMWARE_CATEGORIES,
} from '../monitoring/firmware-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const POLICY_FILE = path.join(CONFIG_DIR, 'firmware-policies.json');

export function loadFirmwarePolicies() {
  const stored = readJsonFileSync(readFileSync, POLICY_FILE, { policies: {} }, { label: 'firmware-policies' });
  return { ...DEFAULT_FIRMWARE_POLICIES, ...(stored.policies ?? {}) };
}

export async function saveFirmwarePolicies(policies) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(POLICY_FILE, JSON.stringify({ policies }, null, 2));
}

export class FirmwarePolicyService {
  getPolicies() {
    return loadFirmwarePolicies();
  }

  validatePolicy(category, action) {
    if (!FIRMWARE_CATEGORIES.includes(category)) {
      return { ok: false, error: 'Invalid firmware category' };
    }
    if (!FIRMWARE_POLICY_ACTIONS.includes(action)) {
      return { ok: false, error: 'Invalid policy action' };
    }
    return { ok: true, category, action };
  }

  async setPolicy(category, action) {
    const validation = this.validatePolicy(category, action);
    if (!validation.ok) return { success: false, error: validation.error };
    const policies = loadFirmwarePolicies();
    policies[category] = action;
    await saveFirmwarePolicies(policies);
    return { success: true, policies };
  }
}

export default new FirmwarePolicyService();