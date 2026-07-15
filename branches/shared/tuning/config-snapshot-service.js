// Timestamped configuration snapshots and rollback.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from './tuning-service.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';
import { loadPersistedLimits } from './cgroup-limits-service.js';
import { warn as logWarn } from '../log.js';

const SNAPSHOT_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'config-snapshots');
const MAX_SNAPSHOTS = 30;

async function readIoSchedulers(_monitor) {
  const devices = [];
  try {
    const names = await fs.readdir('/sys/block');
    for (const name of names) {
      if (/^(loop|ram|zram|dm-)/.test(name)) continue;
      const schedulerPath = `/sys/block/${name}/queue/scheduler`;
      try {
        const raw = await fs.readFile(schedulerPath, 'utf8');
        const active = (/\[([^\]]+)\]/.exec(raw) ?? [])[1] ?? null;
        devices.push({ device: name, scheduler: active });
      } catch {
        // unreadable device
      }
    }
  } catch (error) {
    logWarn('snapshot io scheduler read failed:', error?.message || error);
  }
  return devices;
}

export class ConfigSnapshotService {
  constructor({ monitor = defaultMonitor, tuning = defaultTuning } = {}) {
    this.monitor = monitor;
    this.tuning = tuning;
  }

  async captureState(label = 'manual') {
    const tunables = {};
    for (const entry of TUNABLE_SETTINGS) {
      if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
      try {
        tunables[entry.id] = await entry.readCurrent(this.monitor);
      } catch {
        tunables[entry.id] = null;
      }
    }
    const snapshot = {
      id: `${Date.now()}`,
      label,
      capturedAt: Date.now(),
      profileKey: this.tuning.getCurrentProfileKey?.() ?? null,
      tunables,
      ioSchedulers: await readIoSchedulers(this.monitor),
      cgroupLimits: loadPersistedLimits(),
    };
    await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
    const filePath = path.join(SNAPSHOT_DIR, `${snapshot.id}.json`);
    await fs.writeFile(filePath, JSON.stringify(snapshot, null, 2));
    await this.pruneSnapshots();
    return snapshot;
  }

  async listSnapshots() {
    try {
      const files = (await fs.readdir(SNAPSHOT_DIR)).filter(name => name.endsWith('.json'));
      const snapshots = [];
      for (const file of files) {
        try {
          const raw = await fs.readFile(path.join(SNAPSHOT_DIR, file), 'utf8');
          const parsed = JSON.parse(raw);
          snapshots.push({
            id: parsed.id,
            label: parsed.label,
            capturedAt: parsed.capturedAt,
            profileKey: parsed.profileKey,
          });
        } catch {
          // skip corrupt snapshot
        }
      }
      return snapshots.sort((a, b) => b.capturedAt - a.capturedAt);
    } catch {
      return [];
    }
  }

  async loadSnapshot(id) {
    if (typeof id !== 'string' || !/^\d{10,}$/.test(id)) return null;
    try {
      const raw = await fs.readFile(path.join(SNAPSHOT_DIR, `${id}.json`), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async rollbackSnapshot(id) {
    const snapshot = await this.loadSnapshot(id);
    if (!snapshot) return { success: false, error: 'Snapshot not found' };
    const warnings = [];

    for (const entry of TUNABLE_SETTINGS) {
      const value = snapshot.tunables?.[entry.id];
      if (value == null || !entry.apply) continue;
      try {
        const result = await entry.apply(this.tuning, value, snapshot.tunables);
        if (result && result.success === false) warnings.push(`${entry.id}: ${result.error}`);
      } catch (error) {
        warnings.push(`${entry.id}: ${error?.message || error}`);
      }
    }

    for (const row of snapshot.ioSchedulers ?? []) {
      if (!row?.device || !row?.scheduler) continue;
      const result = await this.tuning.setDeviceIoScheduler(row.device, row.scheduler);
      if (result && result.success === false) warnings.push(`io:${row.device}: ${result.error}`);
    }

    return {
      success: warnings.length === 0,
      warnings,
      error: warnings.join('; '),
      snapshotId: snapshot.id,
    };
  }

  async pruneSnapshots() {
    const list = await this.listSnapshots();
    const stale = list.slice(MAX_SNAPSHOTS);
    await Promise.all(stale.map(row => fs.unlink(path.join(SNAPSHOT_DIR, `${row.id}.json`)).catch(() => {})));
  }
}

export default new ConfigSnapshotService();