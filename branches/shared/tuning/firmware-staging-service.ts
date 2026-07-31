// Firmware update staging queue and scheduled batch application.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { isJsonObject, readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import {
  FIRMWARE_CATEGORIES,
  canScheduleFirmwareUpdate,
  type FirmwareCategory,
} from '../monitoring/firmware-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const STAGING_FILE = path.join(CONFIG_DIR, 'firmware-staging.json');

interface StagedFirmwareEntry {
  readonly id: string;
  readonly name: string;
  readonly category: FirmwareCategory;
  readonly stagedAt: number;
  readonly schedule: { readonly ok: boolean; readonly reasons: string[] };
}

interface FirmwareStagingState {
  queue: StagedFirmwareEntry[];
  scheduledAt: number | null;
}

function isCategory(value: unknown): value is FirmwareCategory {
  return typeof value === 'string' && FIRMWARE_CATEGORIES.some(category => category === value);
}

function parseStagedEntry(value: unknown): StagedFirmwareEntry | null {
  if (!isJsonObject(value) || typeof value.id !== 'string' || !value.id || !isCategory(value.category)) {
    return null;
  }
  const schedule = isJsonObject(value.schedule) ? value.schedule : {};
  return {
    id: value.id,
    name: typeof value.name === 'string' ? value.name : value.id,
    category: value.category,
    stagedAt: typeof value.stagedAt === 'number' && Number.isFinite(value.stagedAt) ? value.stagedAt : 0,
    schedule: {
      ok: schedule.ok === true,
      reasons: Array.isArray(schedule.reasons)
        ? schedule.reasons.filter((reason): reason is string => typeof reason === 'string')
        : [],
    },
  };
}

function loadStaging(): FirmwareStagingState {
  const stored = readJsonFileSync(readFileSync, STAGING_FILE, { queue: [], scheduledAt: null }, { label: 'firmware-staging' });
  const row = isJsonObject(stored) ? stored : {};
  const queue = (Array.isArray(row.queue) ? row.queue : [])
    .flatMap(value => {
      const entry = parseStagedEntry(value);
      return entry ? [entry] : [];
    });
  return {
    queue,
    scheduledAt: typeof row.scheduledAt === 'number' && Number.isFinite(row.scheduledAt)
      ? row.scheduledAt
      : null,
  };
}

async function saveStaging(state: FirmwareStagingState): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(STAGING_FILE, JSON.stringify(state, null, 2));
}

export class FirmwareStagingService {
  listStaged() {
    return loadStaging();
  }

  async stageDevices(devices: readonly unknown[], context: unknown = {}) {
    const state = loadStaging();
    const existing = new Set(state.queue.map(entry => entry.id));
    for (const device of devices) {
      if (!isJsonObject(device) || typeof device.id !== 'string' || existing.has(device.id)) continue;
      const category = isCategory(device.category) ? device.category : 'other';
      const schedule = canScheduleFirmwareUpdate(device, context);
      state.queue.push({
        id: device.id,
        name: typeof device.name === 'string' ? device.name : device.id,
        category,
        stagedAt: Date.now(),
        schedule,
      });
      existing.add(device.id);
    }
    state.queue.sort((a, b) => {
      const order: Readonly<Partial<Record<FirmwareCategory, number>>> = { 'cpu-microcode': 1, gpu: 2, ssd: 3, wifi: 4, bios: 5 };
      return (order[a.category] ?? 9) - (order[b.category] ?? 9);
    });
    await saveStaging(state);
    return state;
  }

  async setScheduledAt(timestamp: unknown) {
    const state = loadStaging();
    state.scheduledAt = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : null;
    await saveStaging(state);
    return state;
  }

  async clearQueue() {
    await saveStaging({ queue: [], scheduledAt: null });
    return { queue: [], scheduledAt: null };
  }

  async popNextReady(context: unknown = {}) {
    const state = loadStaging();
    const idx = state.queue.findIndex(entry => canScheduleFirmwareUpdate(
      { requiresAc: entry.schedule?.reasons?.some(r => /AC power/i.test(r)), requiresReboot: true },
      context
    ).ok || entry.schedule?.ok);
    if (idx < 0) return { state, next: null };
    const [next] = state.queue.splice(idx, 1);
    await saveStaging(state);
    return { state, next };
  }
}

export default new FirmwareStagingService();
