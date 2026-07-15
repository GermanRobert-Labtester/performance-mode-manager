// Apply dracut optimized.conf and optional initramfs regeneration.
import bootOptimization from '../monitoring/boot-optimization-service.js';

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

  async applyOptimizedConf(authSession) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const preview = await this.previewOptimizedConf();
    const script = [
      `cat > '${OPTIMIZED_PATH}' <<'PMM_EOF'\n${preview.content}\nPMM_EOF`,
      `cat > '${UCODE_PATH}' <<'PMM_EOF'\nearly_microcode=yes\nPMM_EOF`,
    ].join(' && ');
    const write = await authSession.runPrivileged('bash', ['-c', script]);
    if (write.success === false) return { success: false, error: write.stderr || 'Failed to write dracut config' };
    return {
      success: true,
      path: OPTIMIZED_PATH,
      omitCount: preview.omitCount,
      note: 'Run dracut -f or reboot after kernel update to rebuild initramfs.',
    };
  }

  async regenerateInitramfs(authSession) {
    if (!authSession) return { success: false, error: 'Authentication required' };
    const kernel = await authSession.runPrivileged('bash', ['-c', 'uname -r']);
    if (kernel.success === false) return { success: false, error: 'Cannot detect running kernel' };
    const kver = (kernel.stdout ?? '').trim();
    const result = await authSession.runPrivileged('dracut', ['-f', `--kver=${kver}`]);
    if (result.success === false) {
      return authSession.runPrivileged('kernel-install', ['dracut', kver]);
    }
    return { success: true, kernel: kver, note: 'Initramfs regenerated — verify boot with systemd-analyze.' };
  }
}

export default new DracutTuningService();