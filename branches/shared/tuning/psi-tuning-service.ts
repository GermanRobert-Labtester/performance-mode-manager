// PSI-triggered remediation: renice, ionice, drop_caches, zram hint, oomd-style kill.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import monitor from '../monitoring/monitor-service.js';
import tuning from './tuning-service.js';
import desktopStabilityTuning from './desktop-stability-tuning-service.js';
import { PRIORITY_RULES } from '../monitoring/desktop-stability-intelligence.js';
import { pickOomdKillCandidate, PSI_REMEDIATION_ACTIONS } from '../monitoring/psi-intelligence.js';
import { isProtectedProcessName } from './process-policy.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { writePrivilegedFile } from './privileged-file-write.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { ZRAM_COMPACT_SCRIPT } from './sensitive-auth.js';


export class PsiTuningService {
  /** @param {import('./sensitive-auth.js').SensitiveAuthSession | null} authSession */
  async applyRemediation(actionId: unknown, authSession: PrivilegedCommandRunner | null = null) {
    if (typeof actionId !== 'string') return { success: false, error: 'Unknown remediation action' };
    const meta = PSI_REMEDIATION_ACTIONS[actionId];
    if (!meta) return { success: false, error: 'Unknown remediation action' };

    const handlers: Record<string, () => Promise<unknown> | unknown> = {
      renice_background: () => this.reniceBackground(authSession),
      ionice_idle: () => this.ioniceBackground(authSession),
      drop_caches: () => this.dropCaches(authSession),
      zram_compact: () => this.zramCompactHint(authSession),
      oomd_kill: () => this.proactiveOomKill(authSession),
      notify: () => ({ success: true, action: actionId, note: 'Handled by trigger monitor' }),
      snapshot: () => ({ success: true, action: actionId, note: 'Handled by trigger monitor' }),
    };
    const handler = handlers[actionId];
    return handler ? handler() : { success: false, error: 'Action not implemented' };
  }

  async reniceBackground(authSession: PrivilegedCommandRunner | null) {
    const processes = await monitor.getProcesses();
    const results = [];
    for (const proc of processes ?? []) {
      if (!proc?.pid || !proc?.name) continue;
      if (isProtectedProcessName(proc.name)) continue;
      // Skip processes already de-prioritized (nice ≥ 5); bump the rest.
      if ((proc.nice ?? 0) >= 5) continue;
      if (!/index|tracker|baloo|updatedb|docker|flatpak|dnf|packagekit/i.test(proc.name)) continue;
      const result = await desktopStabilityTuning.applyProcessNice(proc.pid, Math.min(19, (proc.nice ?? 0) + 5), authSession);
      results.push({ pid: proc.pid, name: proc.name, ...result });
    }
    if (results.length === 0) {
      return { success: false, action: 'renice_background', results, error: 'No matching background processes to renice' };
    }
    const ok = results.some(r => r.success);
    return { success: ok, action: 'renice_background', results };
  }

  async ioniceBackground(authSession: PrivilegedCommandRunner | null) {
    const processes = await monitor.getProcesses();
    const results = [];
    for (const proc of processes ?? []) {
      if (!proc?.pid || !proc?.name) continue;
      if (isProtectedProcessName(proc.name)) continue;
      if (!/dnf|packagekit|flatpak|docker|make|gcc|rustc/i.test(proc.name)) continue;
      const result = await desktopStabilityTuning.applyProcessIonice(proc.pid, 3, 7, authSession);
      results.push({ pid: proc.pid, name: proc.name, ...result });
    }
    if (results.length === 0) {
      return { success: false, action: 'ionice_idle', results, error: 'No matching I/O-heavy background processes found' };
    }
    const ok = results.some(r => r.success);
    return { success: ok, action: 'ionice_idle', results };
  }

  async dropCaches(authSession: PrivilegedCommandRunner | null) {
    try {
      const path = assertSafeSystemPath('/proc/sys/vm/drop_caches', { forWrite: true });
      await fs.writeFile(path, '1\n', 'utf8');
      return { success: true, action: 'drop_caches' };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const write = await writePrivilegedFile(authSession, '/proc/sys/vm/drop_caches', '1\n');
      if (write.success === false) return write;
      return { success: true, action: 'drop_caches' };
    }
  }

  async zramCompactHint(authSession: PrivilegedCommandRunner | null) {
    try {
      await execFileAsync('zramctl', [], { timeout: 5000 });
      if (authSession) {
        return authSession.runPrivileged('bash', ['-c', ZRAM_COMPACT_SCRIPT]);
      }
      // Compaction sysfs (/sys/block/zram*/compact) is root-only, so without an
      // auth session nothing was actually compacted. Report that honestly instead
      // of a false success the UI would surface as "done".
      return {
        success: false,
        needsAuth: true,
        action: 'zram_compact',
        error: 'zram compaction requires elevated privileges',
      };
    } catch {
      return { success: false, error: 'zramctl not available' };
    }
  }

  async proactiveOomKill(_authSession: PrivilegedCommandRunner | null) {
    const processes = await monitor.getProcesses();
    const enriched = (processes ?? []).map(p => ({
      pid: p.pid,
      name: p.name,
      cpu: p.cpu,
      // monitor-service exposes rss in bytes (not `memory`).
      memoryMb: Number.isFinite(p.rss) ? p.rss / (1024 * 1024) : 0,
    }));
    const candidate = pickOomdKillCandidate(enriched, PRIORITY_RULES);
    if (!candidate) return { success: false, error: 'No killable candidate found' };
    if (isProtectedProcessName(candidate.name)) {
      return { success: false, error: 'Candidate is protected' };
    }
    return tuning.killProcess(candidate.pid);
  }
}

export default new PsiTuningService();
