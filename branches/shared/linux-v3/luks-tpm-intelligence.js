// LUKS / TPM intelligence — features 91–98 (cryptsetup, TPM, clevis, swap encryption).

import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseLuksDump,
  parseTpm2PcrRead,
} from '../monitoring/security-extended-intelligence.js';
import { checkEncryptedSwapHibernate } from '../monitoring/sleep-state-intelligence.js';

export function discoverLuksMapperCandidates(lines = []) {
  const candidates = new Set();
  for (const line of lines) {
    const mapper = /\/dev\/mapper\/(\S+)/.exec(line)?.[1];
    if (mapper) candidates.add(`/dev/mapper/${mapper}`);
    const dm = /\/dev\/dm-\d+/.exec(line)?.[0];
    if (dm) candidates.add(dm);
  }
  return [...candidates];
}

export function parseLsblkCryptRows(text) {
  const rows = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const name = cols[0];
    const type = cols[5] ?? cols[4] ?? null;
    const mountpoint = cols.slice(6).join(' ') || null;
    rows.push({
      name: name.startsWith('/dev/') ? name : `/dev/${name}`,
      fstype: cols[1] ?? null,
      mountpoint: mountpoint && mountpoint !== '-' ? mountpoint : null,
      encrypted: type === 'crypt' || /crypt/i.test(cols.join(' ')),
    });
  }
  return rows;
}

export function parseClevisLuksList(text) {
  const bindings = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^-+$/.test(trimmed)) continue;
    const slot = /slot\s*(\d+)/i.exec(trimmed)?.[1] ?? null;
    const policy = /(tpm2|tang|sss|tpm2\+pin|tang\+tpm2)/i.exec(trimmed)?.[1] ?? null;
    if (slot || policy) bindings.push({ slot, policy, raw: trimmed });
  }
  return bindings;
}

export function assessSwapEncryption(swaps = [], cryptRows = []) {
  const encryptedMounts = new Set(cryptRows.filter(r => r.encrypted).map(r => r.name));
  return swaps.map(swap => {
    const file = swap.filename ?? swap.device ?? '';
    const onMapper = /\/dev\/mapper\//.test(file);
    const onDm = /\/dev\/dm-/.test(file);
    const likelyEncrypted = onMapper || onDm || encryptedMounts.has(file);
    return {
      ...swap,
      likelyEncrypted,
      resumeRisk: likelyEncrypted ? 'verify resume= and initramfs clevis binding' : null,
    };
  });
}

export function assessLuksKeyslots(dump) {
  const slots = dump?.keyslots ?? 0;
  return {
    keyslots: slots,
    backupRecommended: slots < 2,
    level: slots < 2 ? 'warning' : 'ok',
    message: slots < 2
      ? 'Single LUKS keyslot — add a backup key before firmware/kernel changes'
      : 'Multiple LUKS keyslots present',
  };
}

export function assessTpmSecureBootBinding(pcrs = []) {
  const pcr7 = pcrs.find(p => p.index === 7);
  return {
    pcr7Present: Boolean(pcr7),
    pcr7Value: pcr7?.value ?? null,
    secureBootBindingReady: Boolean(pcr7?.value),
    clevisHint: 'Bind LUKS to PCR 7 for Secure Boot state; expect re-enrollment after firmware changes.',
    kernelUpdateRisk: 'Avoid binding PCR 9 unless you accept re-enrollment after kernel updates.',
  };
}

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
  const dumps = [];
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
  const audits = [];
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

export async function adviseClevisBinding() {
  const { devices } = await discoverCryptDevices();
  const bindings = [];
  for (const device of devices.slice(0, 2)) {
    const text = await cmd('clevis', ['luks', 'list', '-d', device], 10_000);
    if (text) bindings.push({ device, bindings: parseClevisLuksList(text) });
  }
  const tpmText = await cmd('tpm2_pcrread', ['sha256:7'], 8000);
  const available = bindings.length > 0 || tpmText != null || devices.length > 0;
  const unbound = devices.filter(d => !bindings.some(b => b.device === d));
  return {
    available,
    features: {
      94: makeFeature(
        available ? (unbound.length ? 'info' : 'ok') : 'unavailable',
        { bindings, unboundDevices: unbound, pcr7Sample: tpmText?.trim().slice(0, 120) ?? null },
        available
          ? bindings.length
            ? `Clevis bindings on ${bindings.length} LUKS device(s)`
            : `${unbound.length} LUKS device(s) without Clevis bindings detected`
          : 'Clevis/TPM binding advice unavailable',
        unbound.length
          ? ['Consider clevis luks bind tpm2 for auto-unlock at boot (high-risk — manual enrollment only)']
          : [],
      ),
    },
  };
}

export async function inspectSwapEncryption() {
  const swaps = String(await readSys('/proc/swaps') ?? '')
    .trim()
    .split('\n')
    .slice(1)
    .map(line => {
      const cols = line.trim().split(/\s+/);
      return { filename: cols[0], type: cols[1], sizeKb: Number.parseInt(cols[2], 10) };
    })
    .filter(s => s.filename);
  const { rows } = await discoverCryptDevices();
  const assessed = assessSwapEncryption(swaps, rows);
  const available = swaps.length > 0 || rows.length > 0;
  const encryptedSwap = assessed.filter(s => s.likelyEncrypted);
  return {
    available,
    features: {
      95: makeFeature(
        available ? 'ok' : 'unavailable',
        { swaps: assessed },
        available
          ? `${encryptedSwap.length}/${swaps.length} swap entries appear LUKS-backed`
          : 'Swap encryption state unavailable',
        encryptedSwap.length ? ['Verify resume= and initramfs support for encrypted swap hibernate'] : [],
      ),
    },
  };
}

export async function checkEncryptedSwapHibernateFeature() {
  const swaps = assessSwapEncryption(
    String(await readSys('/proc/swaps') ?? '').trim().split('\n').slice(1).map(line => {
      const cols = line.trim().split(/\s+/);
      return { filename: cols[0] };
    }),
    (await discoverCryptDevices()).rows,
  );
  const encrypted = swaps.some(s => s.likelyEncrypted);
  const check = checkEncryptedSwapHibernate({ swapEncrypted: encrypted, ephemeralKey: false });
  const available = true;
  return {
    available,
    features: {
      96: makeFeature(
        check.level === 'critical' ? 'error' : 'ok',
        check,
        check.message,
        !check.safe ? ['Do not hibernate with ephemeral encrypted swap keys'] : [],
      ),
    },
  };
}

export async function auditLuksKeyslots() {
  const { devices } = await discoverCryptDevices();
  const slotAudits = [];
  for (const device of devices.slice(0, 3)) {
    const text = await cmd('cryptsetup', ['luksDump', device], 10_000);
    if (!text) continue;
    const dump = parseLuksDump(text);
    slotAudits.push({ device, ...assessLuksKeyslots(dump) });
  }
  const available = slotAudits.length > 0;
  const needsBackup = slotAudits.filter(s => s.backupRecommended);
  return {
    available,
    features: {
      97: makeFeature(
        available ? (needsBackup.length ? 'warning' : 'ok') : 'unavailable',
        { slotAudits },
        available
          ? needsBackup.length
            ? `${needsBackup.length} LUKS volume(s) have only one keyslot`
            : 'LUKS keyslot counts look healthy'
          : 'LUKS keyslot audit unavailable',
        needsBackup.length ? ['Add a backup LUKS keyslot with cryptsetup luksAddKey (manual, privileged)'] : [],
      ),
    },
  };
}

export async function assessTpmSecureBootBindingFeature() {
  const text = await cmd('tpm2_pcrread', ['sha256'], 10_000);
  const parsed = parseTpm2PcrRead(text ?? '');
  const assessment = assessTpmSecureBootBinding(parsed.pcrs);
  const available = parsed.pcrs.length > 0;
  return {
    available,
    features: {
      98: makeFeature(
        available ? (assessment.secureBootBindingReady ? 'ok' : 'info') : 'unavailable',
        assessment,
        available
          ? assessment.secureBootBindingReady
            ? 'TPM PCR 7 present — suitable for Secure Boot Clevis binding'
            : 'TPM PCR 7 not readable — Clevis Secure Boot binding may be unavailable'
          : 'TPM Secure Boot binding assessment unavailable',
        assessment.secureBootBindingReady
          ? []
          : ['Install tpm2-tools and ensure firmware TPM 2.0 is enabled'],
      ),
    },
  };
}

export async function collectLuksTpmIntelligence() {
  const parts = await Promise.all([
    inspectLuksVolumes(),
    auditLuksCipherStrength(),
    readTpmPcrs(),
    adviseClevisBinding(),
    inspectSwapEncryption(),
    checkEncryptedSwapHibernateFeature(),
    auditLuksKeyslots(),
    assessTpmSecureBootBindingFeature(),
  ]);
  const features = {};
  let available = false;
  for (const part of parts) {
    if (part.available) available = true;
    Object.assign(features, part.features);
  }
  return { available, features };
}