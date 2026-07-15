// AMDGPU power/performance level controls via DRM sysfs.
import fs from 'fs/promises';
import { assertSafeSystemPath } from '../safe-path.js';

const DPM_LEVELS = new Set(['auto', 'low', 'high', 'manual', 'profile_standard', 'profile_min_sclk', 'profile_min_mclk', 'profile_peak']);

function cardDevicePath(card) {
  const id = String(card ?? '').trim();
  if (!/^card\d+$/.test(id)) return null;
  return `/sys/class/drm/${id}/device`;
}

export class AmdGpuTuningService {
  validateDpmLevel(level) {
    const raw = String(level ?? '').trim().toLowerCase();
    return DPM_LEVELS.has(raw) ? raw : null;
  }

  async setPowerDpmLevel(card, level, { authSession = null } = {}) {
    const device = cardDevicePath(card);
    const validated = this.validateDpmLevel(level);
    if (!device || !validated) {
      return { success: false, error: 'Invalid card or performance level' };
    }
    const target = `${device}/power_dpm_force_performance_level`;
    try {
      assertSafeSystemPath(target, { forWrite: true });
      if (authSession) {
        const shellTarget = target.replace(/'/g, `'\\''`);
        const result = await authSession.runPrivileged('sh', [
          '-c',
          `printf '%s\\n' '${validated}' > '${shellTarget}'`,
        ]);
        if (result?.success === false) {
          return { success: false, error: result.stderr || 'Privileged write failed' };
        }
        return { success: true, level: validated };
      }
      await fs.writeFile(target, `${validated}\n`, 'utf8');
      return { success: true, level: validated };
    } catch (error) {
      if (!authSession) {
        return { success: false, error: `${error?.message || error} — try with authentication` };
      }
      return { success: false, error: error?.message || String(error) };
    }
  }

  async readPowerCap(card) {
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
          if (cap) {
            return {
              capW: Number.parseInt(cap, 10) / 1e6,
              maxCapW: input ? Number.parseInt(input, 10) / 1e6 : null,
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