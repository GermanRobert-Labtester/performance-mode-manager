// LUKS / TPM intelligence — features 91–98 (cryptsetup, TPM, clevis, swap encryption).
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
import {
  parseLuksDump,
  parseTpm2PcrRead,
} from '../monitoring/security-extended-intelligence.js';
import { checkEncryptedSwapHibernate } from '../monitoring/sleep-state-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import {
  discoverLuksMapperCandidates,
  parseLsblkCryptRows,
  parseClevisLuksList,
  assessSwapEncryption,
  assessLuksKeyslots,
  assessTpmSecureBootBinding,
} from './luks-tpm-pure.js';
export * from './luks-tpm-pure.js';
import {
  discoverCryptDevices,
  inspectLuksVolumes,
  auditLuksCipherStrength,
  readTpmPcrs,
  adviseClevisBinding,
  inspectSwapEncryption,
  checkEncryptedSwapHibernateFeature,
  auditLuksKeyslots,
  assessTpmSecureBootBindingFeature,
} from './luks-tpm-collectors.js';
export {
  discoverCryptDevices,
  inspectLuksVolumes,
  auditLuksCipherStrength,
  readTpmPcrs,
  adviseClevisBinding,
  inspectSwapEncryption,
  checkEncryptedSwapHibernateFeature,
  auditLuksKeyslots,
  assessTpmSecureBootBindingFeature,
} from './luks-tpm-collectors.js';

export async function collectLuksTpmIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    inspectLuksVolumes,
    auditLuksCipherStrength,
    readTpmPcrs,
    adviseClevisBinding,
    inspectSwapEncryption,
    checkEncryptedSwapHibernateFeature,
    auditLuksKeyslots,
    assessTpmSecureBootBindingFeature,
  );
}

