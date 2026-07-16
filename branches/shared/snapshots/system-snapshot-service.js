// Full system snapshots for forensic diff mode.

import fs from 'fs/promises';
import os from 'os';
import CODEX_DB from '../storage/json-db.js';
import { execFile } from '../exec.js';

const TABLE = 'system_snapshots';
const MAX_SNAPSHOTS = 50;

async function readSysctlSample(_kernel) {
  const keys = [
    'vm.swappiness', 'vm.vfs_cache_pressure', 'kernel.sched_migration_cost_ns',
    'net.core.rmem_max', 'net.ipv4.tcp_congestion_control',
  ];
  const out = {};
  for (const key of keys) {
    try {
      out[key] = (await fs.readFile(`/proc/sys/${key.replace(/\./g, '/')}`, 'utf8')).trim();
    } catch {
      out[key] = null;
    }
  }
  return out;
}

async function listActiveServices() {
  try {
    const { stdout } = await execFile('systemctl', ['list-units', '--type=service', '--state=active', '--no-pager', '--plain', '--no-legend'], { timeout: 8000 });
    return stdout.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
  } catch {
    return [];
  }
}

async function listLoadedModules() {
  try {
    const raw = await fs.readFile('/proc/modules', 'utf8');
    return raw.split('\n').filter(Boolean).map(l => l.split(/\s+/)[0]);
  } catch {
    return [];
  }
}

async function listMounts() {
  try {
    const raw = await fs.readFile('/proc/mounts', 'utf8');
    return raw.split('\n').filter(Boolean).map(l => {
      const [device, mount, fstype] = l.split(/\s+/);
      return { device, mount, fstype };
    });
  } catch {
    return [];
  }
}

async function listPackages() {
  try {
    const { stdout } = await execFile('rpm', ['-qa', '--qf', '%{NAME}\n'], { timeout: 15000 });
    return stdout.split('\n').filter(Boolean).sort();
  } catch {
    return [];
  }
}

export class SystemSnapshotService {
  constructor({ db = CODEX_DB, kernel = null } = {}) {
    this.db = db;
    this.kernel = kernel;
  }

  async init() {
    await this.db.init();
  }

  async capture({ label = 'manual', dimensions = null } = {}) {
    await this.init();
    const id = `${Date.now()}`;
    const snapshot = {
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
    await this.db.insert(TABLE, snapshot);
    const rows = await this.db.readTable(TABLE);
    if (rows.length > MAX_SNAPSHOTS) {
      await this.db.writeTable(TABLE, rows.slice(-MAX_SNAPSHOTS));
    }
    return snapshot;
  }

  async list() {
    await this.init();
    return this.db.query(TABLE, () => true, { sort: (a, b) => b.capturedAt - a.capturedAt });
  }

  async get(id) {
    const rows = await this.list();
    return rows.find(s => s.id === id) ?? null;
  }
}

export default new SystemSnapshotService();