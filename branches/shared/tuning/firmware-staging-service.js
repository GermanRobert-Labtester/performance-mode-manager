// Firmware update staging queue and scheduled batch application.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readJsonFileSync } from '../safe-json.js';
import { readFileSync } from 'fs';
import { canScheduleFirmwareUpdate } from '../monitoring/firmware-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const STAGING_FILE = path.join(CONFIG_DIR, 'firmware-staging.json');

function loadStaging() {
  return readJsonFileSync(readFileSync, STAGING_FILE, { queue: [], scheduledAt: null }, { label: 'firmware-staging' });
}

async function saveStaging(state) {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(STAGING_FILE, JSON.stringify(state, null, 2));
}

export class FirmwareStagingService {
  listStaged() {
    return loadStaging();
  }

  async stageDevices(devices, context = {}) {
    const state = loadStaging();
    const existing = new Set(state.queue.map(entry => entry.id));
    for (const device of devices ?? []) {
      if (!device?.id || existing.has(device.id)) continue;
      const schedule = canScheduleFirmwareUpdate(device, context);
      state.queue.push({
        id: device.id,
        name: device.name,
        category: device.category,
        stagedAt: Date.now(),
        schedule,
      });
      existing.add(device.id);
    }
    state.queue.sort((a, b) => {
      const order = { 'cpu-microcode': 1, gpu: 2, ssd: 3, wifi: 4, bios: 5 };
      return (order[a.category] ?? 9) - (order[b.category] ?? 9);
    });
    await saveStaging(state);
    return state;
  }

  async setScheduledAt(timestamp) {
    const state = loadStaging();
    state.scheduledAt = Number.isFinite(timestamp) ? timestamp : null;
    await saveStaging(state);
    return state;
  }

  async clearQueue() {
    await saveStaging({ queue: [], scheduledAt: null });
    return { queue: [], scheduledAt: null };
  }

  async popNextReady(context = {}) {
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