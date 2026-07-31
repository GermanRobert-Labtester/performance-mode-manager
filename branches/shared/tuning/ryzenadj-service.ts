// RyzenAdj profile application and persistent systemd unit generation.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { commandAvailable } from '../exec.js';
import {
  AMD_APU_PROFILES,
  buildRyzenadjCliArgs,
} from '../monitoring/amd-intelligence.js';
import { warn as logWarn } from '../log.js';
import type { AmdApuProfile, AmdApuProfileId } from '../monitoring/amd-intelligence.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const UNITS_DIR = path.join(CONFIG_DIR, 'ryzenadj-units');

function isProfileId(value: string): value is AmdApuProfileId {
  return Object.hasOwn(AMD_APU_PROFILES, value);
}

export function resolveRyzenadjProfile(profileId: unknown): AmdApuProfile | null {
  const key = String(profileId ?? '').trim();
  return isProfileId(key) ? AMD_APU_PROFILES[key] : null;
}

export function buildRyzenadjSystemdUnit(
  profile: AmdApuProfile,
  { ryzenadjPath = '/usr/bin/ryzenadj' }: { readonly ryzenadjPath?: string } = {},
): string | null {
  if (!/^\/[a-zA-Z0-9/_.+-]+$/.test(ryzenadjPath)) return null;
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
  validateCustomLimits(limits: unknown) {
    const row = typeof limits === 'object' && limits !== null ? limits : {};
    const profile = {
      stapmMw: Reflect.get(row, 'stapmMw'),
      fastLimitMw: Reflect.get(row, 'fastLimitMw'),
      slowLimitMw: Reflect.get(row, 'slowLimitMw'),
      tctlC: Reflect.get(row, 'tctlC'),
      vrmCurrentMa: Reflect.get(row, 'vrmCurrentMa'),
    };
    const args = buildRyzenadjCliArgs(profile);
    if (!args) return { ok: false, error: 'At least one valid RyzenAdj limit is required' };
    return { ok: true, profile, args };
  }

  async applyProfile(profileId: unknown, authSession: PrivilegedCommandRunner | null | undefined) {
    if (!await commandAvailable('ryzenadj')) {
      return { success: false, error: 'ryzenadj is not installed (sudo dnf install ryzenadj)' };
    }
    if (!authSession) return { success: false, error: 'Authentication required' };
    const preset = resolveRyzenadjProfile(profileId);
    const validation = preset
      ? { ok: true as const, profile: preset, args: buildRyzenadjCliArgs(preset) }
      : this.validateCustomLimits(profileId);
    if (!validation.ok || !validation.args?.length) {
      return { success: false, error: 'error' in validation ? validation.error : 'Invalid RyzenAdj profile' };
    }
    return runRyzenadj(authSession, validation.profile, validation.args);
  }

  async savePersistentUnit(profileId: unknown) {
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

  async installPersistentUnit(profileId: unknown, authSession: PrivilegedCommandRunner | null | undefined) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const saved = await this.savePersistentUnit(profileId);
    if (!saved.success || typeof saved.unitPath !== 'string') return saved;
    // Use the resolved profile id (savePersistentUnit already validated it),
    // never the raw input, so the systemctl unit name is always well-formed.
    const profile = resolveRyzenadjProfile(profileId);
    if (!profile) return { success: false, error: 'Unknown profile id' };
    return installRyzenadjUnit(authSession, saved.unitPath, profile.id);
  }
}

async function runRyzenadj(
  authSession: PrivilegedCommandRunner,
  profile: unknown,
  args: string[],
) {
  try {
    const result = await authSession.runPrivileged('ryzenadj', args);
    if (result.success === false) {
      return { success: false as const, error: result.stderr || result.stdout || 'ryzenadj failed' };
    }
    return { success: true as const, profile, args };
  } catch (error) {
    return { success: false as const, error: sanitizeErrorMessage(error) };
  }
}

async function installRyzenadjUnit(
  authSession: PrivilegedCommandRunner,
  unitPath: string,
  profileId: string,
) {
  const unitName = `pmm-ryzenadj-${profileId}.service`;
  const dest = `/etc/systemd/system/${unitName}`;
  try {
    const copy = await authSession.runPrivileged('cp', [unitPath, dest]);
    if (copy.success === false) {
      return { success: false as const, error: copy.stderr || 'Failed to copy unit file' };
    }
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    if (reload.success === false) {
      return { success: false as const, error: reload.stderr || 'daemon-reload failed' };
    }
    const enable = await authSession.runPrivileged('systemctl', ['enable', '--now', unitName]);
    if (enable.success === false) {
      return { success: false as const, error: enable.stderr || 'systemctl enable failed' };
    }
    return { success: true as const, unitPath: dest };
  } catch (error) {
    logWarn('RyzenAdj unit install failed:', error);
    return { success: false as const, error: sanitizeErrorMessage(error) };
  }
}

export default new RyzenadjService();
