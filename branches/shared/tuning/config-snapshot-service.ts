// Timestamped configuration snapshots and rollback (thin class wrapper).
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from './tuning-service.js';
import { TUNABLE_SETTINGS } from './tunable-settings.js';
import type { TunableController, TunableMonitor } from './tunable-settings.js';
import { loadPersistedLimits, parsePersistedCgroupLimits } from './cgroup-limits-service.js';
import { warn as logWarn } from '../log.js';
import { isJsonObject, safeJsonParseObject } from '../safe-json.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { unlinkBestEffort } from '../fs-best-effort.js';
import {
  readIoSchedulers,
  rollbackTunables,
  rollbackIoSchedulers,
  type ConfigSnapshot,
} from './config-snapshot-helpers.js';

export type { ConfigSnapshot } from './config-snapshot-helpers.js';

const SNAPSHOT_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'config-snapshots');
const MAX_SNAPSHOTS = 30;

interface IoSchedulerSnapshot { readonly device: string; readonly scheduler: string | null }

interface SnapshotTuning extends TunableController {
  getCurrentProfileKey?(): string | null;
  setDeviceIoScheduler(device: string, scheduler: string): unknown | Promise<unknown>;
}

export class ConfigSnapshotService {
  readonly monitor: TunableMonitor;
  readonly tuning: SnapshotTuning;

  constructor({
    monitor = defaultMonitor,
    tuning = defaultTuning,
  }: { readonly monitor?: TunableMonitor; readonly tuning?: SnapshotTuning } = {}) {
    this.monitor = monitor;
    this.tuning = tuning;
  }

  /**
   * Capture a snapshot, but never throw to the caller. Failures are logged so
   * mutation paths that treat snapshots as best-effort still leave an audit trail
   * when rollback will be unavailable.
   */
  async captureStateLogged(label = 'manual'): Promise<ConfigSnapshot | null> {
    try {
      return await this.captureState(label);
    } catch (error: unknown) {
      logWarn(`Pre-change snapshot failed (${label}):`, sanitizeErrorMessage(error));
      return null;
    }
  }

  async captureState(label = 'manual') {
    const tunables: Record<string, unknown> = {};
    for (const entry of TUNABLE_SETTINGS) {
      if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
      try {
        tunables[entry.id] = await entry.readCurrent(this.monitor);
      } catch {
        tunables[entry.id] = null;
      }
    }
    const snapshot = {
      // Collision-resistant id (same-ms captures must not overwrite).
      id: `${Date.now()}${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`,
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
      const snapshots: Array<Pick<ConfigSnapshot, 'id' | 'label' | 'capturedAt' | 'profileKey'>> = [];
      for (const file of files) {
        try {
          const raw = await fs.readFile(path.join(SNAPSHOT_DIR, file), 'utf8');
          const parsed = safeJsonParseObject(raw, null, { label: file });
          if (!parsed || typeof parsed.id !== 'string' || typeof parsed.capturedAt !== 'number') continue;
          snapshots.push({
            id: parsed.id,
            label: typeof parsed.label === 'string' ? parsed.label : 'unknown',
            capturedAt: parsed.capturedAt,
            profileKey: typeof parsed.profileKey === 'string' ? parsed.profileKey : null,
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

  async loadSnapshot(id: unknown): Promise<ConfigSnapshot | null> {
    if (typeof id !== 'string' || !/^\d{10,}$/.test(id)) return null;
    try {
      const raw = await fs.readFile(path.join(SNAPSHOT_DIR, `${id}.json`), 'utf8');
      const parsed = safeJsonParseObject(raw, null, { label: `config snapshot ${id}` });
      if (!parsed || typeof parsed.id !== 'string' || typeof parsed.capturedAt !== 'number') return null;
      const tunables = isJsonObject(parsed.tunables) ? parsed.tunables : {};
      const ioSchedulers: IoSchedulerSnapshot[] = [];
      for (const value of Array.isArray(parsed.ioSchedulers) ? parsed.ioSchedulers : []) {
        if (!isJsonObject(value) || typeof value.device !== 'string') continue;
        ioSchedulers.push({
          device: value.device,
          scheduler: typeof value.scheduler === 'string' ? value.scheduler : null,
        });
      }
      return {
        id: parsed.id,
        label: typeof parsed.label === 'string' ? parsed.label : 'unknown',
        capturedAt: parsed.capturedAt,
        profileKey: typeof parsed.profileKey === 'string' ? parsed.profileKey : null,
        tunables,
        ioSchedulers,
        cgroupLimits: parsePersistedCgroupLimits(parsed.cgroupLimits),
      };
    } catch {
      return null;
    }
  }

  async rollbackSnapshot(id: unknown) {
    const snapshot = await this.loadSnapshot(id);
    if (!snapshot) return { success: false, error: 'Snapshot not found' };
    const warnings = [
      ...await rollbackTunables(this.tuning, snapshot),
      ...await rollbackIoSchedulers(this.tuning, snapshot),
    ];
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
    await Promise.all(stale.map(row => unlinkBestEffort(path.join(SNAPSHOT_DIR, `${row.id}.json`))));
  }
}

export default new ConfigSnapshotService();
