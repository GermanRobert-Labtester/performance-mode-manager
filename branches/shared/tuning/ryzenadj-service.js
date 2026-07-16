// RyzenAdj profile application and persistent systemd unit generation.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import {
  AMD_APU_PROFILES,
  buildRyzenadjCliArgs,
} from '../monitoring/amd-intelligence.js';
import { warn as logWarn } from '../log.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const UNITS_DIR = path.join(CONFIG_DIR, 'ryzenadj-units');

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export function resolveRyzenadjProfile(profileId) {
  const key = String(profileId ?? '').trim();
  return AMD_APU_PROFILES[key] ?? null;
}

export function buildRyzenadjSystemdUnit(profile, { ryzenadjPath = '/usr/bin/ryzenadj' } = {}) {
  const args = buildRyzenadjCliArgs(profile);
  if (!args) return null;
  const execStart = [ryzenadjPath, ...args].join(' ');
  return `[Unit]
Description=Performance Mode Manager RyzenAdj profile (${profile.id})
After=multi-user.target

[Service]
Type=oneshot
ExecStart=${execStart}
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
`;
}

export class RyzenadjService {
  validateCustomLimits(limits) {
    const profile = {
      stapmMw: limits?.stapmMw,
      fastLimitMw: limits?.fastLimitMw,
      slowLimitMw: limits?.slowLimitMw,
      tctlC: limits?.tctlC,
      vrmCurrentMa: limits?.vrmCurrentMa,
    };
    const args = buildRyzenadjCliArgs(profile);
    if (!args) return { ok: false, error: 'At least one valid RyzenAdj limit is required' };
    return { ok: true, profile, args };
  }

  async applyProfile(profileId, authSession) {
    if (!await commandAvailable('ryzenadj')) {
      return { success: false, error: 'ryzenadj is not installed (sudo dnf install ryzenadj)' };
    }
    const preset = typeof profileId === 'string' ? resolveRyzenadjProfile(profileId) : null;
    const validation = preset
      ? { ok: true, profile: preset, args: buildRyzenadjCliArgs(preset) }
      : this.validateCustomLimits(profileId);
    if (!validation.ok || !validation.args?.length) {
      return { success: false, error: validation.error || 'Invalid RyzenAdj profile' };
    }
    try {
      const result = await authSession.runPrivileged('ryzenadj', validation.args);
      if (result.success === false) {
        return { success: false, error: result.stderr || result.stdout || 'ryzenadj failed' };
      }
      return { success: true, profile: validation.profile, args: validation.args };
    } catch (error) {
      return { success: false, error: error?.message || String(error) };
    }
  }

  async savePersistentUnit(profileId) {
    const profile = resolveRyzenadjProfile(profileId);
    if (!profile) return { success: false, error: 'Unknown profile id' };
    const unit = buildRyzenadjSystemdUnit(profile);
    if (!unit) return { success: false, error: 'Could not build systemd unit' };
    await fs.mkdir(UNITS_DIR, { recursive: true });
    const unitPath = path.join(UNITS_DIR, `pmm-ryzenadj-${profile.id}.service`);
    await fs.writeFile(unitPath, unit, 'utf8');
    return {
      success: true,
      unitPath,
      installHint: `sudo cp ${unitPath} /etc/systemd/system/ && sudo systemctl enable --now pmm-ryzenadj-${profile.id}.service`,
    };
  }

  async installPersistentUnit(profileId, authSession) {
    const saved = await this.savePersistentUnit(profileId);
    if (!saved.success) return saved;
    // Use the resolved profile id (savePersistentUnit already validated it),
    // never the raw input, so the systemctl unit name is always well-formed.
    const resolvedId = resolveRyzenadjProfile(profileId).id;
    const unitName = `pmm-ryzenadj-${resolvedId}.service`;
    const dest = `/etc/systemd/system/${unitName}`;
    try {
      const copy = await authSession.runPrivileged('cp', [saved.unitPath, dest]);
      if (copy.success === false) {
        return { success: false, error: copy.stderr || 'Failed to copy unit file' };
      }
      const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
      if (reload.success === false) {
        return { success: false, error: reload.stderr || 'daemon-reload failed' };
      }
      const enable = await authSession.runPrivileged('systemctl', ['enable', '--now', unitName]);
      if (enable.success === false) {
        return { success: false, error: enable.stderr || 'systemctl enable failed' };
      }
      return { success: true, unitPath: dest };
    } catch (error) {
      logWarn('RyzenAdj unit install failed:', error);
      return { success: false, error: error?.message || String(error) };
    }
  }
}

export default new RyzenadjService();