// KDE/GNOME autostart, Wayland tunables, Flatpak background monitor.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { commandAvailable, execFileAsync } from '../exec.js';
import { parseDesktopFile, WAYLAND_KWIN_TUNABLES } from './config-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

const HOME = os.homedir();

export class DesktopSessionService {
  async scanAutostart() {
    const timestamp = Date.now();
    const entries: Array<ReturnType<typeof parseDesktopFile> & { file: string }> = [];
    const dirs = [
      path.join(HOME, '.config/autostart'),
      '/etc/xdg/autostart',
      '/usr/share/gnome/autostart',
    ];
    for (const dir of dirs) {
      let names: string[] = [];
      try {
        names = await fs.readdir(dir);
      } catch {
        continue;
      }
      for (const name of names.filter(n => n.endsWith('.desktop'))) {
        try {
          const text = await fs.readFile(path.join(dir, name), 'utf8');
          const parsed = parseDesktopFile(text, path.join(dir, name));
          entries.push({ file: name, ...parsed });
        } catch {
          // skip
        }
      }
    }
    return {
      timestamp,
      entries: entries.sort((a, b) => (a.hidden === b.hidden ? 0 : a.hidden ? 1 : -1)),
      enabledCount: entries.filter(e => !e.hidden).length,
    };
  }

  async getWaylandTunables() {
    const timestamp = Date.now();
    const current: Record<string, string | null> = {};
    for (const tunable of WAYLAND_KWIN_TUNABLES) {
      current[tunable.key] = process.env[tunable.key] ?? null;
    }
    const plasmaEnv = path.join(HOME, '.config/plasma-workspace/env');
    const snippets: Array<{ file: string; content: string }> = [];
    try {
      const names = await fs.readdir(plasmaEnv);
      for (const name of names) {
        snippets.push({ file: path.join(plasmaEnv, name), content: await fs.readFile(path.join(plasmaEnv, name), 'utf8') });
      }
    } catch {
      // no plasma env
    }
    return {
      timestamp,
      sessionType: process.env.XDG_SESSION_TYPE ?? 'unknown',
      desktop: process.env.XDG_CURRENT_DESKTOP ?? process.env.DESKTOP_SESSION ?? 'unknown',
      tunables: WAYLAND_KWIN_TUNABLES,
      current,
      plasmaEnvSnippets: snippets,
      note: 'Apply persistent changes via ~/.config/plasma-workspace/env/ scripts or /etc/environment.',
    };
  }

  async getFlatpakBackground() {
    const timestamp = Date.now();
    if (!await commandAvailable('flatpak')) {
      return { timestamp, available: false, apps: [] };
    }
    try {
      const { stdout } = await execFileAsync('flatpak', ['ps'], { timeout: 12_000, maxBuffer: 2 * 1024 * 1024 });
      const apps = stdout.trim().split('\n').slice(1).map(line => {
        const cols = line.trim().split(/\s+/);
        const parsedPid = cols[2] ? Number.parseInt(cols[2], 10) : Number.NaN;
        return {
          instance: cols[0] ?? null,
          app: cols[1] ?? null,
          pid: Number.isFinite(parsedPid) ? parsedPid : null,
        };
      }).filter((app): app is { instance: string; app: string; pid: number | null } => app.app != null);
      return { timestamp, available: true, apps, count: apps.length };
    } catch (error) {
      return { timestamp, available: true, apps: [], error: sanitizeErrorMessage(error) };
    }
  }

  async getDesktopSnapshot() {
    const [autostart, wayland, flatpak] = await Promise.all([
      this.scanAutostart(),
      this.getWaylandTunables(),
      this.getFlatpakBackground(),
    ]);
    return { timestamp: Date.now(), autostart, wayland, flatpak };
  }
}

export default new DesktopSessionService();
