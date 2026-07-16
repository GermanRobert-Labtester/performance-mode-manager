import path from 'path';
import os from 'os';
import { execFileAsync } from '../exec.js';
import { buildCleanupPlan, parseDuOutput, CLEANUP_ACTIONS } from './storage-cleanup-intelligence.js';

async function duDir(dir) {
  try {
    const { stdout } = await execFileAsync('du', ['-sb', dir], { timeout: 30_000 });
    return parseDuOutput(stdout, dir);
  } catch {
    return { label: dir, bytes: 0, available: false };
  }
}

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export class StorageCleanupService {
  async scan() {
    const timestamp = Date.now();
    const home = os.homedir();
    const candidates = [];

    if (await commandAvailable('flatpak')) {
      try {
        const { stdout } = await execFileAsync('flatpak', ['list', '--unused', '--columns=application'], { timeout: 15_000 });
        const count = stdout.split('\n').filter(Boolean).length;
        if (count > 0) {
          candidates.push({ id: 'flatpak-unused', label: `Unused Flatpak runtimes (${count})`, bytes: count * 200 * 1024 * 1024, estimated: true });
        }
      } catch {
        // flatpak unavailable
      }
    }

    const cacheDirs = [
      path.join(home, '.cache'),
      '/var/cache/dnf',
      '/var/cache/apt/archives',
    ];
    for (const dir of cacheDirs) {
      const stat = await duDir(dir).catch(() => null);
      if (stat?.bytes > 50 * 1024 * 1024) {
        candidates.push({ id: dir.includes('dnf') ? 'dnf-cache' : 'package-cache', label: `Package/cache: ${dir}`, bytes: stat.bytes });
      }
    }

    try {
      const journal = await execFileAsync('journalctl', ['--disk-usage'], { timeout: 10_000 });
      const m = /(\d+(?:\.\d+)?)([MG])/.exec(journal.stdout ?? '');
      if (m) {
        const mult = m[2] === 'G' ? 1024 ** 3 : 1024 ** 2;
        const bytes = Number.parseFloat(m[1]) * mult;
        if (bytes > 500 * 1024 * 1024) {
          candidates.push({ id: 'journal-vacuum', label: 'Stale journal logs', bytes: bytes - 500 * 1024 * 1024 });
        }
      }
    } catch {
      // journalctl unreadable
    }

    if (await commandAvailable('docker')) {
      try {
        const { stdout } = await execFileAsync('docker', ['system', 'df', '--format', '{{.Size}}'], { timeout: 15_000 });
        const sizes = stdout.split('\n').filter(Boolean);
        let total = 0;
        for (const s of sizes) {
          const m = /(\d+(?:\.\d+)?)([KMG]?B?)/i.exec(s);
          if (m) {
            const n = Number.parseFloat(m[1]);
            const unit = (m[2] ?? 'B').toUpperCase();
            const mult = unit.startsWith('G') ? 1024 ** 3 : unit.startsWith('M') ? 1024 ** 2 : unit.startsWith('K') ? 1024 : 1;
            total += n * mult;
          }
        }
        if (total > 100 * 1024 * 1024) {
          candidates.push({ id: 'docker-prune', label: 'Docker images/volumes', bytes: Math.round(total * 0.4), estimated: true });
        }
      } catch {
        // docker df failed
      }
    }

    const lutrisCache = path.join(home, '.cache/lutris');
    const lutris = await duDir(lutrisCache);
    if (lutris.bytes > 100 * 1024 * 1024) {
      candidates.push({ id: 'lutris-cache', label: 'Lutris installer cache', bytes: lutris.bytes });
    }

    try {
      const kernels = await execFileAsync('rpm', ['-q', 'kernel'], { timeout: 10_000 }).catch(() => ({ stdout: '' }));
      const count = (kernels.stdout ?? '').split('\n').filter(l => l.startsWith('kernel-')).length;
      if (count > 3) {
        candidates.push({ id: 'old-kernels', label: `Old kernel images (${count} installed)`, bytes: (count - 2) * 80 * 1024 * 1024, estimated: true });
      }
    } catch {
      // not rpm-based
    }

    const plan = buildCleanupPlan(candidates);
    return {
      timestamp,
      plan,
      actions: CLEANUP_ACTIONS,
    };
  }

  async executeCleanup(actionId, { authSession = null } = {}) {
    const action = CLEANUP_ACTIONS[actionId];
    if (!action?.command) return { success: false, error: 'Action not available or requires manual steps' };
    try {
      if (authSession?.runPrivileged) {
        await authSession.runPrivileged(action.command[0], action.command.slice(1));
      } else {
        await execFileAsync(action.command[0], action.command.slice(1), { timeout: 120_000 });
      }
      return { success: true, actionId };
    } catch (error) {
      return { success: false, error: error?.message ?? String(error) };
    }
  }
}

export default new StorageCleanupService();