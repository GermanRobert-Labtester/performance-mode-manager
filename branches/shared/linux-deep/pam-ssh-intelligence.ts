// PAM / SSH intelligence — features 21–36.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap, collectMerged } from './helpers.js';
import {
  parsePamStack,
  parsePamDenialLine,
  validatePamStackSafety,
  parseFaillockOutput,
  analyzePasswordPolicy,
  parseLimitsConf,
  scoreSshdConfig,
  parseSshAuditEvents,
  mapProxyJumpConfig,
  PAM_DIR,
  SSHD_CFG,
} from './pam-ssh-pure.js';
export * from './pam-ssh-pure.js';
import {
  listPamServices,
  visualizePamStacks,
  parsePamDenials,
  validatePamSafety,
  faillockStatus,
  auditPasswordPolicy,
  inspectSessionLimits,
  checkSssdHealth,
  scoreSshConfig,
  inventorySshKeys,
  tuneFail2ban,
  parseSshAuditLog,
  mapProxyJumpTopology,
} from './pam-ssh-collectors.js';
export {
  listPamServices,
  visualizePamStacks,
  parsePamDenials,
  validatePamSafety,
  faillockStatus,
  auditPasswordPolicy,
  inspectSessionLimits,
  checkSssdHealth,
  scoreSshConfig,
  inventorySshKeys,
  tuneFail2ban,
  parseSshAuditLog,
  mapProxyJumpTopology,
} from './pam-ssh-collectors.js';

export async function collectPamSshIntelligence() {
  return collectMerged(
    visualizePamStacks,
    parsePamDenials,
    validatePamSafety,
    faillockStatus,
    auditPasswordPolicy,
    inspectSessionLimits,
    checkSssdHealth,
    scoreSshConfig,
    inventorySshKeys,
    tuneFail2ban,
    parseSshAuditLog,
    mapProxyJumpTopology,
  );
}

