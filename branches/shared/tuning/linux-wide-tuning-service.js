// Memory and MAC remediations: OOM drop-ins, sysctl, restorecon, setsebool.
import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { asServiceName } from '../ipc-validate.js';
import { OOM_PROTECTION_LEVELS } from '../monitoring/memory-management-intelligence.js';
import { suggestOomProtectionDropin } from '../monitoring/memory-management-intelligence.js';

const SELINUX_BOOL = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const RESTORECON_ROOTS = ['/var/', '/home/', '/etc/', '/usr/', '/opt/', '/srv/'];

function validRestoreconPath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 256) return null;
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    if (!RESTORECON_ROOTS.some(root => safe.startsWith(root))) return null;
    return safe;
  } catch {
    return null;
  }
}

export class LinuxWideTuningService {
  async applyOomScoreAdjust(serviceName, level = 'soft', authSession = null) {
    const name = asServiceName(serviceName);
    if (!name) return { success: false, error: 'Invalid service name' };
    const cfg = OOM_PROTECTION_LEVELS[level] ?? OOM_PROTECTION_LEVELS.soft;
    const dropin = suggestOomProtectionDropin(name, level);
    const dropInPath = dropin.dropinPath;
    try {
      await fs.mkdir(`/etc/systemd/system/${name}.service.d`, { recursive: true });
      await fs.writeFile(dropInPath, dropin.contents, 'utf8');
      await execFileAsync('systemctl', ['daemon-reload'], { timeout: 15_000 });
      await execFileAsync('systemctl', ['try-restart', `${name}.service`], { timeout: 15_000 });
      return { success: true, path: dropInPath, oomScoreAdjust: cfg.oomScoreAdjust };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(authSession, dropInPath, dropin.contents, { mkdirParent: true });
      if (write.success === false) return write;
      const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
      if (reload.success === false) return reload;
      await authSession.runPrivileged('systemctl', ['try-restart', `${name}.service`]);
      return { success: true, path: dropInPath, oomScoreAdjust: cfg.oomScoreAdjust };
    }
  }

  async setProcessOomScoreAdj(pid, scoreAdj, authSession = null) {
    const p = Number.parseInt(pid, 10);
    const adj = Number.parseInt(scoreAdj, 10);
    if (!Number.isFinite(p) || p <= 0) return { success: false, error: 'Invalid pid' };
    if (!Number.isFinite(adj) || adj < -1000 || adj > 1000) {
      return { success: false, error: 'OOM score adjust must be -1000..1000' };
    }
    const target = `/proc/${p}/oom_score_adj`;
    try {
      await fs.writeFile(target, String(adj), 'utf8');
      return { success: true, pid: p, oomScoreAdj: adj };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      // Prefer privileged file write over shell redirection (no bash -c).
      const { writePrivilegedFile } = await import('./privileged-file-write.js');
      const write = await writePrivilegedFile(authSession, target, `${adj}\n`);
      return write.success === false
        ? write
        : { success: true, pid: p, oomScoreAdj: adj };
    }
  }

  async applyRestorecon(filePath, authSession = null) {
    const safe = validRestoreconPath(filePath);
    if (!safe) return { success: false, error: 'Invalid or disallowed path for restorecon' };
    try {
      await execFileAsync('restorecon', ['-Rv', safe], { timeout: 120_000 });
      return { success: true, path: safe };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('restorecon', ['-Rv', safe]);
    }
  }

  async applySetsebool(booleanName, value = true, authSession = null) {
    const name = String(booleanName ?? '').trim();
    if (!SELINUX_BOOL.test(name)) return { success: false, error: 'Invalid SELinux boolean name' };
    const flag = value ? 'on' : 'off';
    const args = ['-P', name, flag];
    try {
      await execFileAsync('setsebool', args, { timeout: 30_000 });
      return { success: true, boolean: name, value: flag };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('setsebool', args);
    }
  }

  async setMinFreeKbytes(value, authSession = null) {
    const kb = Number.parseInt(value, 10);
    if (!Number.isFinite(kb) || kb < 1024 || kb > 10_485_760) {
      return { success: false, error: 'min_free_kbytes out of range' };
    }
    try {
      await execFileAsync('sysctl', ['-w', `vm.min_free_kbytes=${kb}`], { timeout: 10_000 });
      return { success: true, value: kb };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('sysctl', ['-w', `vm.min_free_kbytes=${kb}`]);
    }
  }
}

export default new LinuxWideTuningService();