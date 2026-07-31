// LUKS / TPM intelligence — features 91–98 (cryptsetup, TPM, clevis, swap encryption).
// Pure + shared decls (async collectors live in luks-tpm-intelligence.ts).

import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseLuksDump,
  parseTpm2PcrRead,
} from '../monitoring/security-extended-intelligence.js';
import { checkEncryptedSwapHibernate } from '../monitoring/sleep-state-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export interface CryptRow {
  readonly name: string;
  readonly fstype: string | null;
  readonly mountpoint: string | null;
  readonly encrypted: boolean;
}
export interface SwapRow {
  readonly filename?: string;
  readonly device?: string;
  readonly type?: string;
  readonly sizeKb?: number;
}

export function discoverLuksMapperCandidates(lines: readonly string[] = []): string[] {
  const candidates = new Set<string>();
  for (const line of lines) {
    const mapper = /\/dev\/mapper\/(\S+)/.exec(line)?.[1];
    if (mapper) candidates.add(`/dev/mapper/${mapper}`);
    const dm = /\/dev\/dm-\d+/.exec(line)?.[0];
    if (dm) candidates.add(dm);
  }
  return [...candidates];
}

export function parseLsblkCryptRows(text: unknown): CryptRow[] {
  const rows: CryptRow[] = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const name = cols[0] ?? '';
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

export function parseClevisLuksList(text: unknown) {
  const bindings: Array<{ slot: string | null; policy: string | null; raw: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^-+$/.test(trimmed)) continue;
    const slot = /slot\s*(\d+)/i.exec(trimmed)?.[1] ?? null;
    const policy = /(tpm2|tang|sss|tpm2\+pin|tang\+tpm2)/i.exec(trimmed)?.[1] ?? null;
    if (slot || policy) bindings.push({ slot, policy, raw: trimmed });
  }
  return bindings;
}

export function assessSwapEncryption(swaps: readonly SwapRow[] = [], cryptRows: readonly CryptRow[] = []) {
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

export function assessLuksKeyslots(dump: ReturnType<typeof parseLuksDump> | null | undefined) {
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

export function assessTpmSecureBootBinding(pcrs: ReadonlyArray<{ readonly index: number; readonly value: string }> = []) {
  const pcr7 = pcrs.find(p => p.index === 7);
  return {
    pcr7Present: Boolean(pcr7),
    pcr7Value: pcr7?.value ?? null,
    secureBootBindingReady: Boolean(pcr7?.value),
    clevisHint: 'Bind LUKS to PCR 7 for Secure Boot state; expect re-enrollment after firmware changes.',
    kernelUpdateRisk: 'Avoid binding PCR 9 unless you accept re-enrollment after kernel updates.',
  };
}

