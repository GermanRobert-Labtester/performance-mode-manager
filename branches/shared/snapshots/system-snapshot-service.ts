// Full typed system snapshots for forensic diff mode.

import fs from 'fs/promises';
import os from 'os';
import CODEX_DB from '../storage/json-db.js';
import { execFile } from '../exec.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord } from '../safe-json.js';

const TABLE = 'system_snapshots';
const MAX_SNAPSHOTS = 50;

export interface SnapshotMount { readonly device: string; readonly mount: string; readonly fstype: string }
export interface SystemSnapshot {
  readonly id: string;
  readonly label: string;
  readonly capturedAt: number;
  readonly sysctl: Readonly<Record<string, string | null>>;
  readonly services: readonly string[];
  readonly kernel: { readonly release: string; readonly cmdline: string };
  readonly mounts: readonly SnapshotMount[];
  readonly modules: readonly string[];
  readonly packages: readonly string[];
  readonly dimensions: readonly string[];
}

function normalizeSnapshot(value: unknown): SystemSnapshot | null {
  const row = cloneJsonRecord(value);
  if (!row || typeof row.id !== 'string' || typeof row.label !== 'string' || typeof row.capturedAt !== 'number') return null;
  const kernel = cloneJsonRecord(row.kernel);
  const sysctl = cloneJsonRecord(row.sysctl) ?? {};
  const mounts = Array.isArray(row.mounts) ? row.mounts.flatMap(item => {
    const mount = cloneJsonRecord(item);
    return mount && typeof mount.device === 'string' && typeof mount.mount === 'string' && typeof mount.fstype === 'string'
      ? [{ device: mount.device, mount: mount.mount, fstype: mount.fstype }]
      : [];
  }) : [];
  return {
    id: row.id,
    label: row.label,
    capturedAt: row.capturedAt,
    sysctl: Object.fromEntries(Object.entries(sysctl).map(([key, item]) => [key, typeof item === 'string' ? item : null])),
    services: Array.isArray(row.services) ? row.services.filter((item): item is string => typeof item === 'string') : [],
    kernel: {
      release: typeof kernel?.release === 'string' ? kernel.release : '',
      cmdline: typeof kernel?.cmdline === 'string' ? kernel.cmdline : '',
    },
    mounts,
    modules: Array.isArray(row.modules) ? row.modules.filter((item): item is string => typeof item === 'string') : [],
    packages: Array.isArray(row.packages) ? row.packages.filter((item): item is string => typeof item === 'string') : [],
    dimensions: Array.isArray(row.dimensions) ? row.dimensions.filter((item): item is string => typeof item === 'string') : [],
  };
}

async function readSysctlSample(_kernel: unknown): Promise<Record<string, string | null>> {
  const keys = [
    'vm.swappiness', 'vm.vfs_cache_pressure', 'kernel.sched_migration_cost_ns',
    'net.core.rmem_max', 'net.ipv4.tcp_congestion_control',
  ];
  const out: Record<string, string | null> = {};
  for (const key of keys) {
    try {
      out[key] = (await fs.readFile(`/proc/sys/${key.replace(/\./g, '/')}`, 'utf8')).trim();
    } catch {
      out[key] = null;
    }
  }
  return out;
}

async function listActiveServices(): Promise<string[]> {
  try {
    const { stdout } = await execFile('systemctl', ['list-units', '--type=service', '--state=active', '--no-pager', '--plain', '--no-legend'], { timeout: 8000 });
    return stdout.split('\n').map(l => l.trim().split(/\s+/)[0]).filter((item): item is string => Boolean(item));
  } catch {
    return [];
  }
}

async function listLoadedModules(): Promise<string[]> {
  try {
    const raw = await fs.readFile('/proc/modules', 'utf8');
    return raw.split('\n').filter(Boolean).map(l => l.split(/\s+/)[0]).filter((item): item is string => Boolean(item));
  } catch {
    return [];
  }
}

async function listMounts(): Promise<SnapshotMount[]> {
  try {
    const raw = await fs.readFile('/proc/mounts', 'utf8');
    return raw.split('\n').filter(Boolean).map(l => {
      const [device, mount, fstype] = l.split(/\s+/);
      return device && mount && fstype ? { device, mount, fstype } : null;
    }).filter((item): item is SnapshotMount => item !== null);
  } catch {
    return [];
  }
}

async function listPackages(): Promise<string[]> {
  try {
    const { stdout } = await execFile('rpm', ['-qa', '--qf', '%{NAME}\n'], { timeout: 15000 });
    return stdout.split('\n').filter(Boolean).sort();
  } catch {
    return [];
  }
}

export class SystemSnapshotService {
  readonly db: JsonDb;
  readonly kernel: unknown;

  constructor({ db = CODEX_DB, kernel = null }: { readonly db?: JsonDb; readonly kernel?: unknown } = {}) {
    this.db = db;
    this.kernel = kernel;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async capture({ label = 'manual', dimensions = null }: {
    readonly label?: string;
    readonly dimensions?: readonly string[] | null;
  } = {}): Promise<SystemSnapshot> {
    await this.init();
    const id = `${Date.now()}`;
    const snapshot: SystemSnapshot = {
      id,
      label,
      capturedAt: Date.now(),
      sysctl: await readSysctlSample(this.kernel),
      services: await listActiveServices(),
      kernel: {
        release: os.release(),
        cmdline: await fs.readFile('/proc/cmdline', 'utf8').catch(() => ''),
      },
      mounts: await listMounts(),
      modules: await listLoadedModules(),
      packages: await listPackages(),
      dimensions: dimensions ?? ['sysctl', 'services', 'kernel', 'mounts', 'modules', 'packages'],
    };
    await this.db.insert(TABLE, cloneJsonRecord(snapshot) ?? {});
    const rows = await this.db.readTable(TABLE);
    if (rows.length > MAX_SNAPSHOTS) {
      await this.db.writeTable(TABLE, rows.slice(-MAX_SNAPSHOTS));
    }
    return snapshot;
  }

  async list(): Promise<SystemSnapshot[]> {
    await this.init();
    const rows = await this.db.query(TABLE, () => true, {
      sort: (a, b) => Number(b.capturedAt ?? 0) - Number(a.capturedAt ?? 0),
    });
    return rows.map(normalizeSnapshot).filter((row): row is SystemSnapshot => row !== null);
  }

  async get(id: string): Promise<SystemSnapshot | null> {
    const rows = await this.list();
    return rows.find(s => s.id === id) ?? null;
  }
}

export default new SystemSnapshotService();
