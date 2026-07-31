// Process governance: impact ranker, cgroup limits, Flatpak, reports, snapshots.
import { escapeHtml, loadingState, programName } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { isJsonObject } from '../shared/safe-json.js';
import { finiteNumberOrNull } from './renderer-contracts.js';

export type NoticeLevel = 'success' | 'warning' | 'error';
export type GovernanceAction = 'apply-limits' | 'clear-limits' | 'health-report' | 'benchmark' | 'rollback';

interface GovernanceProcess {
  readonly pid: number;
  readonly name: string;
  readonly impactScore: number | null;
  readonly cpu: number | null;
  readonly rssBytes: number;
  readonly rss: number;
  readonly hiddenTax: boolean;
}

interface FlatpakProcess {
  readonly appId: string;
  readonly memoryBytes: number;
  readonly impactScore: number | null;
}

export interface GovernanceSnapshot {
  readonly processes: { readonly ranked: GovernanceProcess[] };
  readonly flatpak: { readonly running: FlatpakProcess[] };
  readonly security: {
    readonly audit: { readonly active: boolean; readonly cpuPercent: number | null };
    readonly selinux: { readonly mode: string; readonly denialsPerHour: number | null };
  };
}

export interface ConfigSnapshot {
  readonly id: string;
  readonly label: string | null;
  readonly capturedAt: number;
}

export interface GovernanceViewOptions {
  readonly getGovernanceSnapshot: () => Promise<unknown>;
  readonly setCgroupLimits: (limits: {
    readonly pid: number;
    readonly cpuCores: number;
    readonly memoryMb: number;
  }) => Promise<unknown>;
  readonly removeCgroupLimits: (payload: { readonly pid: number }) => Promise<unknown>;
  readonly generateHealthReport: () => Promise<unknown>;
  readonly listConfigSnapshots: () => Promise<unknown>;
  readonly rollbackConfigSnapshot: (id: string) => Promise<unknown>;
  readonly runBenchmark: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

interface ActionResult {
  readonly success: boolean;
  readonly error: string | null;
}

interface BenchmarkResult {
  readonly available: boolean;
  readonly opsPerSec: number | null;
  readonly note: string | null;
}


function nonNegativeNumber(value: unknown): number {
  const parsed = finiteNumberOrNull(value);
  return parsed !== null && parsed >= 0 ? parsed : 0;
}

export function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function parseProcesses(value: unknown): GovernanceProcess[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const pid = finiteNumberOrNull(candidate.pid);
    if (pid === null || !Number.isInteger(pid) || pid <= 0) return [];
    return [{
      pid,
      name: nonEmptyText(candidate.name) ?? '?',
      impactScore: finiteNumberOrNull(candidate.impactScore),
      cpu: finiteNumberOrNull(candidate.cpu),
      rssBytes: nonNegativeNumber(candidate.rssBytes),
      rss: nonNegativeNumber(candidate.rss),
      hiddenTax: candidate.hiddenTax === true,
    }];
  });
}

function parseFlatpakProcesses(value: unknown): FlatpakProcess[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const appId = nonEmptyText(candidate.appId);
    if (!appId) return [];
    return [{
      appId,
      memoryBytes: nonNegativeNumber(candidate.memoryBytes),
      impactScore: finiteNumberOrNull(candidate.impactScore),
    }];
  });
}

export function parseGovernanceSnapshot(value: unknown): GovernanceSnapshot | null {
  if (!isJsonObject(value)) return null;
  const processes = isJsonObject(value.processes) ? value.processes : {};
  const flatpak = isJsonObject(value.flatpak) ? value.flatpak : {};
  const security = isJsonObject(value.security) ? value.security : {};
  const audit = isJsonObject(security.audit) ? security.audit : {};
  const selinux = isJsonObject(security.selinux) ? security.selinux : {};
  return {
    processes: { ranked: parseProcesses(processes.ranked) },
    flatpak: { running: parseFlatpakProcesses(flatpak.running) },
    security: {
      audit: {
        active: audit.active === true,
        cpuPercent: finiteNumberOrNull(audit.cpuPercent),
      },
      selinux: {
        mode: nonEmptyText(selinux.mode) ?? 'unknown',
        denialsPerHour: finiteNumberOrNull(selinux.denialsPerHour),
      },
    },
  };
}

export function parseConfigSnapshots(value: unknown): ConfigSnapshot[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const id = nonEmptyText(candidate.id);
    const capturedAt = finiteNumberOrNull(candidate.capturedAt);
    if (!id || !/^\d{10,}$/.test(id) || capturedAt === null || capturedAt <= 0) return [];
    return [{ id, capturedAt, label: nonEmptyText(candidate.label) }];
  });
}

export function parseActionResult(value: unknown): ActionResult {
  if (!isJsonObject(value)) return { success: false, error: null };
  return { success: value.success === true, error: nonEmptyText(value.error) };
}

export function parseBenchmarkResult(value: unknown): BenchmarkResult {
  if (!isJsonObject(value)) return { available: false, opsPerSec: null, note: null };
  return {
    available: value.available === true,
    // Current BenchmarkService returns opsPerSec. Keep score as a compatibility
    // fallback for older injected services rather than displaying an em dash.
    opsPerSec: finiteNumberOrNull(value.opsPerSec) ?? finiteNumberOrNull(value.score),
    note: nonEmptyText(value.note),
  };
}

export function actionButton(label: string, action: GovernanceAction, attrs = ''): string {
  return `<button type="button" class="action-btn" data-gov-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

