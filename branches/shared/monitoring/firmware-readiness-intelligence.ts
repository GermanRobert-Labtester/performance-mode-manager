// fwupd readiness checker and firmware audit ledger helpers.

export function assessFirmwareReadiness({
  uefiMode,
  efivarfsMounted,
  efivarfsRw,
  fwupdDevicesOk,
  secureBoot,
  pendingCapsules,
}: {
  uefiMode?: unknown;
  efivarfsMounted?: unknown;
  efivarfsRw?: unknown;
  fwupdDevicesOk?: unknown;
  secureBoot?: unknown;
  pendingCapsules?: unknown;
} = {}) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const pending = Number(pendingCapsules);
  if (!uefiMode) blockers.push('System not booted in UEFI mode');
  if (!efivarfsMounted) blockers.push('efivarfs not mounted — EFI variable access unavailable');
  if (efivarfsMounted && !efivarfsRw) warnings.push('efivarfs mounted read-only — updates may fail');
  if (!fwupdDevicesOk) blockers.push('fwupdmgr get-devices failed or returned no devices');
  if (secureBoot === 'enabled') warnings.push('Secure Boot enabled — some updates need signed capsules');
  if (Number.isSafeInteger(pending) && pending > 0) warnings.push(`${pending} pending capsule(s) require reboot`);
  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    level: blockers.length ? 'critical' : warnings.length ? 'warning' : 'ok',
  };
}

export interface FirmwareAuditEntry {
  timestamp: number;
  deviceId: string;
  deviceName: string;
  beforeVersion: string | null;
  afterVersion: string | null;
  success: boolean;
  rollbackRisk: boolean;
  notes: string | null;
}

export function buildFirmwareAuditEntry({
  deviceId,
  deviceName,
  beforeVersion,
  afterVersion,
  success,
  notes,
}: Omit<FirmwareAuditEntry, 'timestamp' | 'success' | 'rollbackRisk' | 'notes'> & {
  success: unknown;
  notes?: string | null;
}): FirmwareAuditEntry {
  return {
    timestamp: Date.now(),
    deviceId,
    deviceName,
    beforeVersion,
    afterVersion,
    success: Boolean(success),
    rollbackRisk: !success || Boolean(
      beforeVersion && afterVersion && beforeVersion !== afterVersion,
    ),
    notes: notes ?? null,
  };
}

export function summarizeFirmwareLedger(entries: readonly unknown[] = []) {
  const attempts = entries.length;
  const successes = entries.filter((entry) => (
    typeof entry === 'object' && entry !== null && Reflect.get(entry, 'success') === true
  )).length;
  const rollbacks = entries.filter((entry) => (
    typeof entry === 'object' && entry !== null && Reflect.get(entry, 'rollbackRisk') === true
  )).length;
  return { attempts, successes, failures: attempts - successes, rollbackRiskCount: rollbacks };
}
