// Apply dracut optimized.conf and optional initramfs regeneration.
import os from 'os';
import bootOptimization from '../monitoring/boot-optimization-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  writePrivilegedFile,
  type PrivilegedCommandRunner,
} from './privileged-file-write.js';

const OPTIMIZED_PATH = '/etc/dracut.conf.d/pmm-optimized.conf';
const UCODE_PATH = '/etc/dracut.conf.d/pmm-ucode.conf';

export class DracutTuningService {
  async previewOptimizedConf() {
    const snapshot = await bootOptimization.getBootOptimizationSnapshot();
    return {
      path: OPTIMIZED_PATH,
      content: snapshot.optimizedConf,
      omitCount: snapshot.omitModules.length,
      estimatedSavingsSec: snapshot.estimatedInitrdSavingsSec,
    };
  }

  async applyOptimizedConf(authSession: PrivilegedCommandRunner | null | undefined) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const preview = await this.previewOptimizedConf();
    const optimized = typeof preview.content === 'string' ? preview.content : '';
    const writeOptimized = await writePrivilegedFile(
      authSession,
      OPTIMIZED_PATH,
      optimized.endsWith('\n') ? optimized : `${optimized}\n`
    );
    if (writeOptimized.success === false) {
      return { success: false, error: writeOptimized.stderr || 'Failed to write dracut config' };
    }
    const writeUcode = await writePrivilegedFile(authSession, UCODE_PATH, 'early_microcode=yes\n');
    if (writeUcode.success === false) {
      return { success: false, error: writeUcode.stderr || 'Failed to write microcode conf' };
    }
    return {
      success: true,
      path: OPTIMIZED_PATH,
      omitCount: preview.omitCount,
      note: 'Run dracut -f or reboot after kernel update to rebuild initramfs.',
    };
  }

  async regenerateInitramfs(authSession: PrivilegedCommandRunner | null | undefined) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    // os.release() is the same string `uname -r` prints — no root shell needed.
    const kver = os.release().trim();
    if (!/^[\w.+-]+$/.test(kver)) return { success: false, error: 'Cannot detect running kernel' };
    const result = await authSession.runPrivileged('dracut', ['-f', `--kver=${kver}`]);
    if (result.success === false) {
      const fallback = await authSession.runPrivileged('kernel-install', ['dracut', kver]);
      return fallback.success === true
        ? { success: true, kernel: kver, note: 'Initramfs regenerated with kernel-install.' }
        : { success: false, error: fallback.stderr ? sanitizeErrorMessage(fallback.stderr) : 'kernel-install failed' };
    }
    return { success: true, kernel: kver, note: 'Initramfs regenerated — verify boot with systemd-analyze.' };
  }
}

export default new DracutTuningService();
