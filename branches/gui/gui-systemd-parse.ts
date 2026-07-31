// System administration: package boot impact, systemd security, timers, config, desktop.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { asKernelParamCategory, asSchedulerTunableKey, asSchedulerTunableValue } from '../shared/ipc-validators/kernel.js';
import { asCronEntryId, asSystemdUnit } from '../shared/ipc-validators/systemOps.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

type NoticeLevel = 'success' | 'warning' | 'error';
export type KernelCategory = 'all' | 'amd' | 'gpu' | 'io' | 'security' | 'network' | 'general';

export interface MutationResult {
  readonly success: boolean;
  readonly error: string;
}

export interface SystemdViewOptions {
  readonly getSystemOpsSnapshot: () => Promise<unknown>;
  readonly previewHardening?: (unit: string) => Promise<unknown>;
  readonly applyHardening: (unit: string) => Promise<unknown>;
  readonly migrateCron: (id: string) => Promise<unknown>;
  readonly commitEtcConfig: (label: string) => Promise<unknown>;
  readonly applyDracutOptimized: () => Promise<unknown>;
  readonly regenerateInitramfs: () => Promise<unknown>;
  readonly applySchedulerTunable: (key: string, value: number) => Promise<unknown>;
  readonly runKconfigTuneStep: () => Promise<unknown>;
  readonly getServiceSecurityDetail: (unit: string) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

export interface SystemOpsSnapshot {
  readonly bootBackend: { readonly backend: string; readonly distroFamily: string };
  readonly kernelParams: readonly {
    readonly key: string; readonly category: KernelCategory; readonly source: string;
    readonly booted: string; readonly pending: string;
  }[];
  readonly packages: {
    readonly packageCount: number; readonly estimatedBootDeltaSec: number | null;
    readonly warnings: readonly string[];
    readonly kernelUpdates: readonly { readonly name: string; readonly pending: string }[];
  };
  readonly systemd: {
    readonly security: {
      readonly unsafeCount: number;
      readonly services: readonly {
        readonly unit: string; readonly exposure: number | null; readonly predicate: string;
        readonly canInspect: boolean; readonly canHarden: boolean;
      }[];
    };
    readonly timers: {
      readonly count: number;
      readonly collisions: readonly { readonly slot: string; readonly units: readonly string[] }[];
    };
    readonly mac: { readonly name: string; readonly hardeningNote: string };
  };
  readonly cron: readonly {
    readonly id: string; readonly schedule: string; readonly command: string; readonly canMigrate: boolean;
  }[];
  readonly desktop: {
    readonly autostartCount: number; readonly flatpakCount: number;
    readonly wayland: {
      readonly desktop: string; readonly sessionType: string;
      readonly tunables: readonly { readonly key: string; readonly description: string }[];
    };
  };
  readonly config: {
    readonly repoDir: string; readonly sysctlConflictCount: number; readonly initramfsBackend: string;
    readonly suggestions: readonly { readonly key: string; readonly reason: string }[];
  };
  readonly boot: {
    readonly hardware: { readonly rootFs: string; readonly hasNvme: boolean; readonly isLaptop: boolean };
    readonly omitModuleCount: number; readonly estimatedSavingsSec: number | null;
    readonly hostonly: { readonly recommendation: string; readonly reason: string; readonly fallbackNote: string };
    readonly initrd: { readonly sizeMb: number | null; readonly path: string };
    readonly microcode: { readonly ok: boolean; readonly loadedRevision: string; readonly issues: readonly string[] };
    readonly pareto: {
      readonly recommendedLabel: string; readonly note: string;
      readonly points: readonly { readonly label: string; readonly sizeMb: number | null; readonly decompressSec: number | null }[];
    };
    readonly optimizedConf: string;
  };
  readonly kernelTuning: {
    readonly preemption: string; readonly recommended: string; readonly preemptNote: string;
    readonly audioTarget: string;
    readonly schedulers: readonly {
      readonly key: string; readonly current: string; readonly defaultValue: number | null; readonly note: string;
    }[];
    readonly nextKey: string; readonly note: string;
  };
  unitDetail: ServiceSecurityDetail | null;
}

interface ServiceSecurityDetail {
  readonly available: boolean;
  readonly hardeningPreview: string;
  readonly error: string;
}

export type SystemdCommand =
  | { readonly action: 'commit-etc'; readonly freshAuth: true }
  | { readonly action: 'harden'; readonly unit: string; readonly freshAuth: true }
  | { readonly action: 'migrate-cron'; readonly id: string; readonly freshAuth: true }
  | { readonly action: 'filter-category'; readonly category: KernelCategory; readonly freshAuth: false }
  | { readonly action: 'inspect-unit'; readonly unit: string; readonly freshAuth: false }
  | { readonly action: 'apply-dracut'; readonly freshAuth: true }
  | { readonly action: 'regen-initrd'; readonly freshAuth: true }
  | { readonly action: 'kconfig-tune'; readonly freshAuth: false }
  | { readonly action: 'sched-default'; readonly key: string; readonly value: number; readonly freshAuth: true };



export function nonNegativeInteger(value: unknown): number {
  const number = finiteNumberOrNull(value);
  return number !== null && Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

export function stringList(value: unknown, limit = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = textValue(candidate);
    return parsed ? [parsed] : [];
  });
}

export function rows<T>(value: unknown, limit: number, parse: (candidate: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((candidate) => {
    const parsed = parse(candidate);
    return parsed ? [parsed] : [];
  });
}

export function nested(value: unknown, key: string): Record<string, unknown> {
  return isJsonObject(value) && isJsonObject(value[key]) ? value[key] : {};
}

export function inspectableUnit(value: unknown): string | null {
  const unit = asSystemdUnit(value);
  return unit && /\.(?:service|socket)$/.test(unit) ? unit : null;
}

export function hardenableUnit(value: unknown): string | null {
  const unit = asSystemdUnit(value);
  return unit?.endsWith('.service') ? unit : null;
}

const KERNEL_CATEGORIES = new Set([
  'all', 'amd', 'gpu', 'io', 'security', 'network', 'general',
]);

export function kernelCategory(value: unknown): KernelCategory | null {
  const category = asKernelParamCategory(value);
  if (!category || !KERNEL_CATEGORIES.has(category)) return null;
  return category as KernelCategory;
}

export function mutationResult(value: unknown): MutationResult {
  return {
    success: isJsonObject(value) && value.success === true,
    error: isJsonObject(value) ? textValue(value.error) ?? '' : '',
  };
}

export function parseServiceDetail(value: unknown): ServiceSecurityDetail {
  return {
    available: isJsonObject(value) && value.available === true,
    hardeningPreview: isJsonObject(value) ? textValue(value.hardeningPreview, 16_384) ?? '' : '',
    error: isJsonObject(value) ? textValue(value.error) ?? '' : '',
  };
}

export function parseSystemdCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
): SystemdCommand | null {
  if (typeof action !== 'string') return null;
  const build = SYSTEMD_COMMAND_BUILDERS[action];
  return build ? build(data) : null;
}

const SYSTEMD_COMMAND_BUILDERS: Record<string, (data: Readonly<Record<string, string | undefined>>) => SystemdCommand | null> = {
    'kconfig-tune': (data) => ({ action: 'kconfig-tune', freshAuth: false }),
    'filter-category': (data) => {
      const category = kernelCategory(data.category);
      return category ? { action: 'filter-category', category, freshAuth: false } : null;
    },
    'inspect-unit': (data) => {
      const unit = inspectableUnit(data.unit);
      return unit ? { action: 'inspect-unit', unit, freshAuth: false } : null;
    },
    harden: (data) => {
      const unit = hardenableUnit(data.unit);
      return unit ? { action: 'harden', unit, freshAuth: true } : null;
    },
    'migrate-cron': (data) => {
      const id = asCronEntryId(data.cronId);
      return id ? { action: 'migrate-cron', id, freshAuth: true } : null;
    },
    'sched-default': (data) => {
      const key = asSchedulerTunableKey(data.schedKey);
      const value = asSchedulerTunableValue(data.schedDefault);
      return key && value !== null
        ? { action: 'sched-default', key, value, freshAuth: true }
        : null;
    },
  
};



export {
  actionButton,
  parseSystemOpsSnapshot,
} from './gui-systemd-snapshot.js';
