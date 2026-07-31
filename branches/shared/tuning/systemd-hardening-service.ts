// Auto-hardening drop-in generator and application.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { buildHardeningOverride } from '../monitoring/systemd-intelligence.js';
import systemdAdmin from '../monitoring/systemd-admin-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import {
  writePrivilegedFile,
  type PrivilegedCommandRunner,
} from './privileged-file-write.js';
import { rmBestEffort } from '../fs-best-effort.js';


const DROPIN_ROOT = '/etc/systemd/system';

function safeUnitName(unit: unknown): string | null {
  if (typeof unit !== 'string' || !/^[a-zA-Z0-9@._-]+\.service$/.test(unit)) return null;
  return unit;
}

export class SystemdHardeningService {
  async previewOverride(unit: unknown) {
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

  async verifyUnitContent(unit: unknown, content: unknown) {
    const name = safeUnitName(unit);
    if (!name || typeof content !== 'string' || content.length > 16_384) {
      return { ok: false, error: 'Invalid unit or content' };
    }
    // mkdtemp gives an unpredictable path (no symlink pre-creation race in the
    // shared /tmp), and the directory is always removed afterwards.
    let tmpDir: string | null = null;
    try {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-verify-'));
      const dropinPath = path.join(tmpDir, `${name}.d`, 'hardening.conf');
      await fs.mkdir(path.dirname(dropinPath), { recursive: true });
      await fs.writeFile(dropinPath, content, 'utf8');
      await execFileAsync('systemd-analyze', ['verify', dropinPath], { timeout: 10_000 });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: sanitizeErrorMessage(error) };
    } finally {
      if (tmpDir) await rmBestEffort(tmpDir);
    }
  }

  async applyOverride(
    unit: unknown,
    authSession: PrivilegedCommandRunner | null | undefined,
    content: string | null = null,
  ) {
    const name = safeUnitName(unit);
    if (!name || !authSession) return { success: false, error: 'Invalid request' };
    const previewResult = content === null ? await this.previewOverride(name) : null;
    if (previewResult && !previewResult.success) return previewResult;
    const preview = content ?? previewResult?.content;
    if (typeof preview !== 'string') return { success: false, error: 'No hardening content available' };
    const verify = await this.verifyUnitContent(name, preview);
    if (!verify.ok) return { success: false, error: verify.error || 'systemd-analyze verify failed' };
    return writeHardeningDropIn(authSession, name, preview);
  }
}

async function writeHardeningDropIn(
  authSession: PrivilegedCommandRunner,
  name: string,
  preview: string,
) {
  const dropinDir = `${DROPIN_ROOT}/${name}.d`;
  const dropinFile = `${dropinDir}/pmm-hardening.conf`;
  const write = await writePrivilegedFile(
    authSession,
    dropinFile,
    preview.endsWith('\n') ? preview : `${preview}\n`,
    { mkdirParent: true },
  );
  if (write.success === false) return { success: false as const, error: write.stderr || 'Failed to write drop-in' };
  const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
  if (reload.success === false) return { success: false as const, error: reload.stderr || 'daemon-reload failed' };
  return { success: true as const, path: dropinFile, note: 'Restart the service manually to apply hardening.' };
}

export default new SystemdHardeningService();
