// System health: DNS cache, journal, USB, coredumps, SMART, packages, locale, timers, dmesg.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import {
  asCoredumpConfPatch,
  asDnsDotProvider,
  asJournalMaxUse,
  asJournalVacuumSize,
  asMotdScript,
  asPackageCacheCategory,
  asUsbSysfsPath,
} from '../shared/ipc-contracts/system-health.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

export const JOURNAL_CRIT_BYTES = 2 * 1024 ** 3;

export type Severity = 'healthy' | 'warning' | 'critical' | 'info' | 'suggestion';
type NoticeLevel = 'success' | 'warning' | 'error';

export interface HealthViewOptions {
  readonly getSystemHealthSnapshot: () => Promise<unknown>;
  readonly vacuumJournal: (size: string) => Promise<unknown>;
  readonly setJournaldMaxUse: (value: string) => Promise<unknown>;
  readonly setUsbAutosuspend: (path: string, enabled: boolean) => Promise<unknown>;
  readonly purgeCoredumps: () => Promise<unknown>;
  readonly updateCoredumpConf: (patch: Readonly<Record<string, string>>) => Promise<unknown>;
  readonly installMotdScript: (script: string) => Promise<unknown>;
  readonly cleanPackageCache: (category: string) => Promise<unknown>;
  readonly applyDnsOverTls: (provider: string) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

export interface HealthSnapshot {
  readonly alerts: readonly string[];
  readonly dns: {
    readonly available: boolean; readonly slow: boolean; readonly hitRatePct: number | null;
    readonly cacheSize: number | null; readonly hits: number | null; readonly misses: number | null; readonly suggestion: string;
  } | null;
  readonly journal: {
    readonly bytes: number | null; readonly human: string; readonly level: Severity;
    readonly conf: { readonly systemMaxUse: string; readonly storage: string };
  } | null;
  readonly usbDevices: readonly {
    readonly enabled: boolean; readonly path: string | null; readonly sysfsName: string;
    readonly product: string; readonly manufacturer: string; readonly label: string;
  }[];
  readonly coredump: { readonly count: number; readonly bytes: number; readonly maxUse: string } | null;
  readonly smartDevices: readonly {
    readonly level: Severity; readonly device: string; readonly type: string; readonly percentageUsed: number | null;
    readonly health: string; readonly temperatureC: number | null;
  }[];
  readonly packageRows: readonly { readonly category: string; readonly bytes: number | null; readonly count: number | null }[];
  readonly packageTotalBytes: number | null;
  readonly logrotateFlagged: readonly { readonly name: string; readonly issues: readonly string[] }[];
  readonly cronCount: number;
  readonly environment: {
    readonly waylandHints: readonly string[];
    readonly vars: readonly { readonly name: string; readonly value: string; readonly source: string }[];
  };
  readonly locale: { readonly lang: string; readonly timezone: string; readonly ntp: string; readonly issues: readonly string[] };
  readonly dot: { readonly dnsOverTls: string; readonly dns: readonly string[] };
  readonly tempCache: { readonly tmpOnTmpfs: boolean; readonly dirs: readonly { readonly name: string; readonly bytes: number | null; readonly reclaimable: boolean }[] };
  readonly timers: { readonly rawCount: number; readonly collisionCount: number; readonly collisions: readonly string[] };
  readonly restartFlagged: readonly { readonly unit: string; readonly issues: readonly string[] }[];
  readonly kernelMessages: readonly { readonly priority: string; readonly line: string; readonly fix: string; readonly matched: boolean }[];
  readonly deepMetrics: { readonly bpftrace: boolean; readonly bcc: boolean; readonly perf: boolean; readonly kpatch: boolean; readonly note: string };
  readonly sandboxNote: string;
  readonly motdPreview: string | null;
}

export type HealthCommand =
  | { readonly action: 'vacuum-journal'; readonly size: string; readonly freshAuth: true }
  | { readonly action: 'journal-max'; readonly value: string; readonly freshAuth: true }
  | { readonly action: 'usb-toggle'; readonly path: string; readonly enabled: boolean; readonly freshAuth: false }
  | { readonly action: 'purge-coredump'; readonly freshAuth: true }
  | { readonly action: 'coredump-conf'; readonly patch: Readonly<Record<string, string>>; readonly freshAuth: true }
  | { readonly action: 'install-motd'; readonly script: string; readonly freshAuth: false }
  | { readonly action: 'clean-cache'; readonly category: string; readonly freshAuth: true }
  | { readonly action: 'apply-dot'; readonly provider: string; readonly freshAuth: true };


export function nonNegativeInteger(value: unknown): number | null {
  const number = finiteNumberOrNull(value);
  return number !== null && Number.isSafeInteger(number) && number >= 0 ? number : null;
}


export function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const text = textValue(candidate);
    return text ? [text] : [];
  });
}

export function rows<T>(value: unknown, limit: number, parse: (value: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

export function severity(value: unknown, fallback: Severity = 'info'): Severity {
  const known = value === 'healthy' || value === 'warning' || value === 'critical';
  const soft = value === 'info' || value === 'suggestion';
  return known || soft ? value : fallback;
}


export {
  actionResult,
  badge,
  button,
  formatBytes,
  parseHealthCommand,
  parseHealthSnapshot,
} from './gui-health-snapshot.js';
