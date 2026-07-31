// Systemd drop-in content builder for app optimization rules.

import { writePrivilegedFile, type PrivilegedCommandRunner } from '../tuning/privileged-file-write.js';
import type { AppOptimizationRule } from './normalise-rule.js';
import type { InstallSystemdDropInResult } from './app-optimization-types.js';

const SAFE_UNIT = /^[A-Za-z0-9@_.-]+\.service$/;

export function buildDropInLines(
  rule: AppOptimizationRule,
  allocatorPath: string | null,
): string[] {
  const lines = ['# Managed by Performance Mode Manager — app optimisation profile', '[Service]'];
  if (allocatorPath) lines.push(`Environment="LD_PRELOAD=${allocatorPath}"`);
  if (rule.affinity) lines.push(`CPUAffinity=${rule.affinity}`);
  if (rule.oomScoreAdj != null) lines.push(`OOMScoreAdjust=${rule.oomScoreAdj}`);
  if (rule.numa?.cpuNodes || rule.numa?.memoryNodes) {
    lines.push('# NUMA binding requires a unit-specific ExecStart wrapper; see rule preview.');
  }
  return lines;
}

export async function installDropInForRule(args: {
  unit: string;
  rule: AppOptimizationRule;
  allocatorPath: string | null;
  authSession: PrivilegedCommandRunner;
}): Promise<InstallSystemdDropInResult> {
  const { unit, rule, allocatorPath, authSession } = args;
  if (!SAFE_UNIT.test(unit)) return { success: false, error: 'Invalid systemd service unit' };
  if (rule.allocator !== 'none' && !allocatorPath) {
    return { success: false, error: `${rule.allocator} is not installed` };
  }
  const lines = buildDropInLines(rule, allocatorPath);
  const target = `/etc/systemd/system/${unit}.d/30-pmm-app-optimizer.conf`;
  const write = await writePrivilegedFile(authSession, target, `${lines.join('\n')}\n`, { mkdirParent: true });
  if (write.success === false) return { success: false, error: write.stderr };
  const reload = await authSession.runPrivileged('systemctl', ['daemon-reload']);
  if (reload.success === false) {
    const err = typeof reload.stderr === 'string' && reload.stderr.length > 0
      ? reload.stderr
      : 'Failed to reload systemd units';
    return { success: false, error: err };
  }
  return { success: true, target, content: lines.join('\n') };
}
