// LUKS / TPM intelligence — features 91–98 (cryptsetup, TPM, clevis, swap encryption).
// Async collectors extracted from luks-tpm-intelligence.ts.
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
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

export async function discoverCryptDevices() {
  const lsblk = await cmd('lsblk', ['-pn', '-o', 'NAME,FSTYPE,MOUNTPOINT,TYPE']);
  const rows = parseLsblkCryptRows(lsblk ?? '');
  const mappers = discoverLuksMapperCandidates((await cmd('dmsetup', ['table']))?.split('\n') ?? []);
  const fromLsblk = rows.filter(r => r.encrypted || r.fstype === 'crypto_LUKS').map(r => r.name);
  const devices = [...new Set([...fromLsblk, ...mappers])].slice(0, 6);
  return { rows, devices };
}
export async function inspectLuksVolumes() {
  const { devices, rows } = await discoverCryptDevices();
  const dumps: Array<{ device: string; dump: ReturnType<typeof parseLuksDump> }> = [];
  for (const device of devices.slice(0, 3)) {
    const text = await cmd('cryptsetup', ['luksDump', device], 10_000);
    if (text) dumps.push({ device, dump: parseLuksDump(text) });
  }
  const available = dumps.length > 0 || rows.some(r => r.encrypted);
  return {
    available,
    features: {
      91: makeFeature(
        available ? 'ok' : 'unavailable',
        { devices, dumps, lsblk: rows.filter(r => r.encrypted).slice(0, 8) },
        available
          ? `${dumps.length} LUKS volume(s) inspected via cryptsetup luksDump`
          : 'No LUKS volumes discovered (cryptsetup/lsblk)',
        [],
      ),
    },
  };
}
export async function auditLuksCipherStrength() {
  const { devices } = await discoverCryptDevices();
  const audits: Array<{ device: string; cipher: string | null; weakCipher: boolean; level: string }> = [];
  for (const device of devices.slice(0, 3)) {
    const text = await cmd('cryptsetup', ['luksDump', device], 10_000);
    if (!text) continue;
    const dump = parseLuksDump(text);
    audits.push({ device, cipher: dump.cipher, weakCipher: dump.weakCipher, level: dump.level });
  }
  const weak = audits.filter(a => a.weakCipher);
  const available = audits.length > 0;
  return {
    available,
    features: {
      92: makeFeature(
        available ? (weak.length ? 'warning' : 'ok') : 'unavailable',
        { audits },
        available
          ? weak.length
            ? `${weak.length} LUKS volume(s) use legacy ciphers`
            : `LUKS cipher audit OK for ${audits.length} volume(s)`
          : 'LUKS cipher audit unavailable',
        weak.length ? ['Plan LUKS re-encryption to aes-xts-plain64 with sufficient key size (guidance only)'] : [],
      ),
    },
  };
}
export async function readTpmPcrs() {
  const text = await cmd('tpm2_pcrread', ['sha256'], 10_000)
    ?? await cmd('tpm2_pcrread', [], 10_000);
  const parsed = parseTpm2PcrRead(text ?? '');
  const available = parsed.pcrs.length > 0;
  return {
    available,
    features: {
      93: makeFeature(
        available ? 'ok' : 'unavailable',
        parsed,
        available
          ? `${parsed.pcrs.length} TPM PCR values read (sha256)`
          : 'tpm2_pcrread unavailable — TPM tools or TPM hardware missing',
        [],
      ),
    },
  };
}

export {
  adviseClevisBinding,
  inspectSwapEncryption,
  checkEncryptedSwapHibernateFeature,
  auditLuksKeyslots,
  assessTpmSecureBootBindingFeature,
} from './luks-tpm-collectors-part2.js';
