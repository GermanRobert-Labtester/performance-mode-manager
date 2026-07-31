// LUKS/TPM collectors (part 2).
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseLuksDump,
  parseTpm2PcrRead,
} from '../monitoring/security-extended-intelligence.js';
import { checkEncryptedSwapHibernate } from '../monitoring/sleep-state-intelligence.js';
import {
  parseClevisLuksList,
  assessSwapEncryption,
  assessLuksKeyslots,
  assessTpmSecureBootBinding,
} from './luks-tpm-pure.js';
import { discoverCryptDevices } from './luks-tpm-collectors.js';

export async function adviseClevisBinding() {
  const { devices } = await discoverCryptDevices();
  const bindings: Array<{ device: string; bindings: ReturnType<typeof parseClevisLuksList> }> = [];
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
    .flatMap(line => {
      const cols = line.trim().split(/\s+/);
      const filename = cols[0];
      if (!filename) return [];
      return [{ filename, type: cols[1] ?? '', sizeKb: Number.parseInt(cols[2] ?? '', 10) }];
    });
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
    }).filter((swap): swap is { filename: string } => typeof swap.filename === 'string'),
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
  const slotAudits: Array<{ device: string } & ReturnType<typeof assessLuksKeyslots>> = [];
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

