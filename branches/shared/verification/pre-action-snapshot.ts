// Narrow pre-action snapshots for rollback and verification diff.

import type { KernelInterface } from '../testing/kernel-interface.js';
import type { VerificationParams, VerificationSpec } from './verification-contracts.js';
import { isJsonObject } from '../safe-json.js';

export type SnapshotValue = string | number | boolean | null;

export interface PreActionSnapshot {
  capturedAt: number;
  values: Record<string, SnapshotValue>;
}

interface RestoreTunables {
  writeGrub?: (value: string) => unknown | Promise<unknown>;
}

export interface SnapshotRestoreKernel {
  writeSysctl(key: string, value: unknown): unknown | Promise<unknown>;
}

function primitive(value: unknown): SnapshotValue | undefined {
  if (value === null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value;
  return undefined;
}

export function parsePreActionSnapshot(value: unknown): PreActionSnapshot | null {
  if (!isJsonObject(value)) return null;
  const capturedAt =
    typeof value.capturedAt === 'number' && Number.isFinite(value.capturedAt)
      ? value.capturedAt
      : 0;
  const values: Record<string, SnapshotValue> = {};
  const rawValues = isJsonObject(value.values) ? value.values : {};
  for (const [key, item] of Object.entries(rawValues)) {
    const normalized = primitive(item);
    if (normalized !== undefined) values[key] = normalized;
  }
  return { capturedAt, values };
}

async function captureSurfaceValues(
  snap: PreActionSnapshot,
  surface: readonly string[],
  params: VerificationParams,
  kernel: KernelInterface,
): Promise<void> {
  if (surface.includes('vm.swappiness') || params.key === 'swappiness') {
    snap.values['vm.swappiness'] = await safeReadSysctl(kernel, 'vm.swappiness');
    snap.values['psi.memory.avg10'] = await safeReadPsi(kernel, 'memory');
  }
  if (typeof params.key === 'string') {
    const sysctlKey = params.key.includes('.') ? params.key : `vm.${params.key}`;
    snap.values[sysctlKey] = await safeReadSysctl(kernel, sysctlKey);
  }
  if (surface.includes('grub_cmdline')) {
    snap.values.grub = await safeReadFile(kernel, '/etc/default/grub');
    snap.values.boot_time_ms = await safeBootTime(kernel);
  }
}

function captureParamMarkers(snap: PreActionSnapshot, params: VerificationParams): void {
  const profileKey = primitive(params.profileKey);
  if (profileKey !== undefined) snap.values.profileKey = profileKey;
  const epp = primitive(params.epp ?? params.value);
  if (epp !== undefined) snap.values.epp = epp;
}

export async function capturePreActionSnapshot(
  spec: Pick<VerificationSpec, 'surface'> | null,
  params: VerificationParams,
  kernel: KernelInterface,
): Promise<PreActionSnapshot> {
  const surface = spec?.surface ?? [];
  const snap: PreActionSnapshot = { capturedAt: Date.now(), values: {} };
  await captureSurfaceValues(snap, surface, params, kernel);

  const unit =
    typeof params.unit === 'string'
      ? params.unit
      : typeof params.name === 'string'
        ? `${params.name}.service`
        : null;
  if (unit) snap.values[`service:${unit}`] = await safeServiceState(kernel, unit);
  captureParamMarkers(snap, params);
  return snap;
}

async function safeReadSysctl(kernel: KernelInterface, key: string): Promise<string | null> {
  try {
    return await kernel.readSysctl(key);
  } catch {
    return null;
  }
}

async function safeReadPsi(kernel: KernelInterface, resource: string): Promise<number | null> {
  try {
    const raw = await kernel.readFile(`/proc/pressure/${resource}`);
    const match = /some avg10=([\d.]+)/.exec(raw);
    return match?.[1] ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

async function safeServiceState(kernel: KernelInterface, unit: string): Promise<string> {
  try {
    const { stdout } = await kernel.runCommand('systemctl', ['is-active', unit]);
    return stdout.trim();
  } catch {
    return 'unknown';
  }
}

async function safeReadFile(kernel: KernelInterface, filePath: string): Promise<string | null> {
  try {
    return await kernel.readFile(filePath);
  } catch {
    return null;
  }
}

async function safeBootTime(kernel: KernelInterface): Promise<number | null> {
  try {
    const { stdout } = await kernel.runCommand('systemd-analyze', []);
    const match = /= ([\d.]+)s/.exec(stdout);
    return match?.[1] ? Math.round(Number(match[1]) * 1_000) : null;
  } catch {
    return null;
  }
}

function isRestorableKey(key: string): boolean {
  if (key.startsWith('service:')) return false;
  return key !== 'profileKey' && key !== 'epp' && key !== 'boot_time_ms';
}

async function restoreOneValue(
  key: string,
  value: SnapshotValue,
  kernel: SnapshotRestoreKernel,
  tunables: RestoreTunables | null,
): Promise<boolean> {
  if (key === 'grub') {
    if (!tunables?.writeGrub || typeof value !== 'string') return false;
    try {
      await tunables.writeGrub(value);
      return true;
    } catch {
      return false;
    }
  }
  try {
    await kernel.writeSysctl(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function restoreFromPreSnapshot(
  preSnapshot: PreActionSnapshot | null | undefined,
  kernel: SnapshotRestoreKernel,
  tunables: RestoreTunables | null = null,
): Promise<{
  restored: Array<{ key: string; value: SnapshotValue }>;
  failed: string[];
  success: boolean;
  expected: number;
}> {
  if (!preSnapshot?.values) {
    return { restored: [], failed: [], success: false, expected: 0 };
  }
  const restored: Array<{ key: string; value: SnapshotValue }> = [];
  const failed: string[] = [];
  let expected = 0;

  for (const [key, value] of Object.entries(preSnapshot.values)) {
    if (value == null || !isRestorableKey(key)) continue;
    expected += 1;
    const ok = await restoreOneValue(key, value, kernel, tunables);
    if (ok) restored.push({ key, value });
    else failed.push(key);
  }

  return {
    restored,
    failed,
    expected,
    // Full restore only; partial restores must not report success.
    success: expected > 0 && failed.length === 0,
  };
}

export default { capturePreActionSnapshot, restoreFromPreSnapshot };
