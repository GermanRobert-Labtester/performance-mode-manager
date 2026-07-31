// Homed / user intelligence — features 99–106 (homectl, passwd, sudoers, namespaces).
import fs from 'fs/promises';
import path from 'path';
import { cmd, readSys, makeFeature, parseKeyValueFile, collectMerged } from './helpers.js';
import { parseLsnsOutput } from '../monitoring/container-cgroup-intelligence.js';
import { parseCgroupMemoryMax } from '../monitoring/process-governance-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  parseHomectlList,
  auditPasswdPolicy,
  scanSudoersRisk,
  summarizeUserNamespaces,
  parseLingeringUsers,
} from './homed-user-pure.js';
export * from './homed-user-pure.js';
import {
  readSudoersRiskFiles,
  inventoryHomedUsers,
  checkSystemdHomedStatus,
  auditPasswdPolicyFeature,
  scanSudoersRiskFeature,
  checkUserNamespaceAvailability,
  inventoryNamespaces,
  auditUserSliceLimits,
  inventoryLingeringUsers,
} from './homed-user-collectors.js';
export {
  readSudoersRiskFiles,
  inventoryHomedUsers,
  checkSystemdHomedStatus,
  auditPasswdPolicyFeature,
  scanSudoersRiskFeature,
  checkUserNamespaceAvailability,
  inventoryNamespaces,
  auditUserSliceLimits,
  inventoryLingeringUsers,
} from './homed-user-collectors.js';

export async function collectHomedUserIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    inventoryHomedUsers,
    checkSystemdHomedStatus,
    auditPasswdPolicyFeature,
    scanSudoersRiskFeature,
    checkUserNamespaceAvailability,
    inventoryNamespaces,
    auditUserSliceLimits,
    inventoryLingeringUsers,
  );
}

