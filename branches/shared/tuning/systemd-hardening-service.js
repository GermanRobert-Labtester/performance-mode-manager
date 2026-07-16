// Auto-hardening drop-in generator and application.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { buildHardeningOverride } from '../monitoring/systemd-intelligence.js';
import systemdAdmin from '../monitoring/systemd-admin-service.js';
import { writePrivilegedFile } from './privileged-file-write.js';


const DROPIN_ROOT = '/etc/systemd/system';

function safeUnitName(unit) {
  if (typeof unit !== 'string' || !/^[a-zA-Z0-9@._-]+\.service$/.test(unit)) return null;
  return unit;
}

export class SystemdHardeningService {
  async previewOverride(unit) {
    const name = safeUnitName(unit);
    if (!name) return { success: false, error: 'Invalid service unit' };
    const detail = await systemdAdmin.getServiceSecurityDetail(name);
    return {
      success: true,
      unit: name,
      exposure: detail.exposure,
      content: detail.hardeningPreview ?? buildHardeningOverride(name, detail.exposure),
      missing: detail.missing ?? [],
    };
  }

  async verifyUnitContent(unit, content) {
    const name = safeUnitName(unit);
    if (!name || typeof content !== 'string' || content.length > 16_384) {
      return { ok: false, error: 'Invalid unit or content' };
    }
    // mkdtemp gives an unpredictable path (no symlink pre-creation race in the
    // shared /tmp), and the directory is always removed afterwards.
    let tmpDir = null;
    try {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-verify-'));
      const dropinPath = path.join(tmpDir, `${name}.d`, 'hardening.conf');
      await fs.mkdir(path.dirname(dropinPath), { recursive: true });
      await fs.writeFile(dropinPath, content, 'utf8');
      await execFileAsync('systemd-analyze', ['verify', dropinPath], { timeout: 10_000 });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error?.stderr || error?.message || String(error) };
    } finally {
      if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async applyOverride(unit, authSession, content = null) {
    const name = safeUnitName(unit);
    if (!name || !authSession) return { success: false, error: 'Invalid request' };
    const preview = content ?? (await this.previewOverride(name)).content;
    const verify = await this.verifyUnitContent(name, preview);
    if (!verify.ok) return { success: false, error: verify.error || 'systemd-analyze verify failed' };

    const dropinDir = `${DROPIN_ROOT}/${name}.d`;
    const dropinFile = `${dropinDir}/pmm-hardening.conf`;
    const write = await writePrivilegedFile(
      authSession,
      dropinFile,
      preview.endsWith('\n') ? preview : `${preview}\n`,
      { mkdirParent: true }
    );
    if (write.success === false) return { success: false, error: write.stderr || 'Failed to write drop-in' };
    const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
    if (reload.success === false) return { success: false, error: reload.stderr || 'daemon-reload failed' };
    return { success: true, path: dropinFile, note: 'Restart the service manually to apply hardening.' };
  }
}

export default new SystemdHardeningService();