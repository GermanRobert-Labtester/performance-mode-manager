// AMDGPU power/performance level controls via DRM sysfs.
import fs from 'fs/promises';
import { assertSafeSystemPath } from '../safe-path.js';
import {
  writePrivilegedFile,
  type PrivilegedCommandRunner,
} from './privileged-file-write.js';

const DPM_LEVEL_VALUES = [
  'auto',
  'low',
  'high',
  'manual',
  'profile_standard',
  'profile_min_sclk',
  'profile_min_mclk',
  'profile_peak',
] as const;
export type AmdGpuDpmLevel = (typeof DPM_LEVEL_VALUES)[number];

export interface SetPowerDpmOptions {
  authSession?: PrivilegedCommandRunner | null;
}

export type SetPowerDpmResult =
  | { success: true; level: AmdGpuDpmLevel }
  | { success: false; error: string };

export interface PowerCap {
  capW: number;
  maxCapW: number | null;
}

function isAmdGpuDpmLevel(value: string): value is AmdGpuDpmLevel {
  return DPM_LEVEL_VALUES.some((level) => level === value);
}

function cardDevicePath(card: unknown): string | null {
  const id = String(card ?? '').trim();
  if (!/^card\d+$/.test(id)) return null;
  return `/sys/class/drm/${id}/device`;
}

export class AmdGpuTuningService {
  validateDpmLevel(level: unknown): AmdGpuDpmLevel | null {
    const raw = String(level ?? '').trim().toLowerCase();
    return isAmdGpuDpmLevel(raw) ? raw : null;
  }

  async setPowerDpmLevel(
    card: unknown,
    level: unknown,
    options: SetPowerDpmOptions = {},
  ): Promise<SetPowerDpmResult> {
    const { authSession = null } = options;
    const device = cardDevicePath(card);
    const validated = this.validateDpmLevel(level);
    if (!device || !validated) {
      return { success: false, error: 'Invalid card or performance level' };
    }
    const target = `${device}/power_dpm_force_performance_level`;
    try {
      assertSafeSystemPath(target, { forWrite: true });
      if (authSession) {
        const result = await writePrivilegedFile(authSession, target, `${validated}\n`);
        if (result?.success === false) {
          return { success: false, error: result.stderr || 'Privileged write failed' };
        }
      } else {
        await fs.writeFile(target, `${validated}\n`, 'utf8');
      }
      return { success: true, level: validated };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const suffix = authSession ? '' : ' — try with authentication';
      return { success: false, error: `${message}${suffix}` };
    }
  }

  async readPowerCap(card: unknown): Promise<PowerCap | null> {
    const device = cardDevicePath(card);
    if (!device) return null;
    try {
      const capPath = `${device}/hwmon`;
      const hwmons = await fs.readdir(assertSafeSystemPath(capPath, { forWrite: false }));
      for (const hwmon of hwmons) {
        const base = `${capPath}/${hwmon}`;
        try {
          const [cap, input] = await Promise.all([
            fs.readFile(`${base}/power1_cap`, 'utf8').catch(() => null),
            fs.readFile(`${base}/power1_cap_max`, 'utf8').catch(() => null),
          ]);
          const capMicrowatts = cap ? Number.parseInt(cap, 10) : Number.NaN;
          if (Number.isFinite(capMicrowatts) && capMicrowatts >= 0) {
            const maxCapMicrowatts = input ? Number.parseInt(input, 10) : Number.NaN;
            return {
              capW: capMicrowatts / 1e6,
              maxCapW: Number.isFinite(maxCapMicrowatts) && maxCapMicrowatts >= 0
                ? maxCapMicrowatts / 1e6
                : null,
            };
          }
        } catch {
          // next hwmon
        }
      }
    } catch {
      return null;
    }
    return null;
  }
}

export default new AmdGpuTuningService();
