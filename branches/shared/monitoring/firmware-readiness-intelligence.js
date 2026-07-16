// fwupd readiness checker and firmware audit ledger helpers.

export function assessFirmwareReadiness({
  uefiMode,
  efivarfsMounted,
  efivarfsRw,
  fwupdDevicesOk,
  secureBoot,
  pendingCapsules,
} = {}) {
  const blockers = [];
  const warnings = [];
  if (!uefiMode) blockers.push('System not booted in UEFI mode');
  if (!efivarfsMounted) blockers.push('efivarfs not mounted — EFI variable access unavailable');
  if (efivarfsMounted && !efivarfsRw) warnings.push('efivarfs mounted read-only — updates may fail');
  if (!fwupdDevicesOk) blockers.push('fwupdmgr get-devices failed or returned no devices');
  if (secureBoot === 'enabled') warnings.push('Secure Boot enabled — some updates need signed capsules');
  if (pendingCapsules > 0) warnings.push(`${pendingCapsules} pending capsule(s) require reboot`);
  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    level: blockers.length ? 'critical' : warnings.length ? 'warning' : 'ok',
  };
}

export function buildFirmwareAuditEntry({ deviceId, deviceName, beforeVersion, afterVersion, success, notes }) {
  return {
    timestamp: Date.now(),
    deviceId,
    deviceName,
    beforeVersion,
    afterVersion,
    success: Boolean(success),
    rollbackRisk: !success || (beforeVersion && afterVersion && beforeVersion !== afterVersion),
    notes: notes ?? null,
  };
}

export function summarizeFirmwareLedger(entries = []) {
  const attempts = entries.length;
  const successes = entries.filter(e => e.success).length;
  const rollbacks = entries.filter(e => e.rollbackRisk).length;
  return { attempts, successes, failures: attempts - successes, rollbackRiskCount: rollbacks };
}