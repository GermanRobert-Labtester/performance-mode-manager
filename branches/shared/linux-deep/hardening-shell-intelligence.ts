// Hardening / shell intelligence — features 126–150.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { cmd, cmdAllowingPartial, readSys, readProcPid, listProcPids, makeFeature, samplePids, type FeatureMap, collectMerged } from './helpers.js';
import {
  parseSysctlHardening,
  parseFindSuid,
  auditPathEntries,
  scanEnvironSecrets,
  auditShellHistory,
  checkXdgCompliance,
} from './hardening-shell-pure.js';
export * from './hardening-shell-pure.js';
import {
  kernelHardeningAdvisor,
  suidSgidAudit,
  worldWritableScan,
  pathIntegrityAudit,
  envSecretLeakScan,
  shellHistoryAudit,
  tmuxInventory,
  xdgCompliance,
  systemdUserSession,
  wifiRegDomain,
  rfkillState,
} from './hardening-shell-collectors.js';
export {
  kernelHardeningAdvisor,
  suidSgidAudit,
  worldWritableScan,
  pathIntegrityAudit,
  envSecretLeakScan,
  shellHistoryAudit,
  tmuxInventory,
  xdgCompliance,
  systemdUserSession,
  wifiRegDomain,
  rfkillState,
} from './hardening-shell-collectors.js';

export async function collectHardeningShellIntelligence() {
  return collectMerged(
    kernelHardeningAdvisor,
    suidSgidAudit,
    worldWritableScan,
    pathIntegrityAudit,
    envSecretLeakScan,
    shellHistoryAudit,
    tmuxInventory,
    xdgCompliance,
    systemdUserSession,
    wifiRegDomain,
    rfkillState,
  );
}

