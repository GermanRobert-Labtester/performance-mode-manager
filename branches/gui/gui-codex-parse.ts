// GUI: Codex deep diagnostics — immediate system forensics.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { cloneJsonRecord, isJsonObject } from '../shared/safe-json.js';
import {
  asBpftraceScriptId,
  asPluginId,
  asPluginInstallPayload,
  type PluginInstallPayload,
} from '../shared/ipc-validators/codex.js';

type NoticeLevel = 'success' | 'warning' | 'error' | 'info';
type Severity = 'critical' | 'warning' | 'ok' | 'unknown';

export interface CodexViewOptions {
  readonly getCodexSnapshot: () => Promise<unknown>;
  readonly saveSysctlBaseline: () => Promise<unknown>;
  readonly runBpftraceScript: (id: string, durationSeconds: number) => Promise<unknown>;
  readonly checkCodexUpdates: () => Promise<unknown>;
  readonly getPluginCatalog: (query: string) => Promise<unknown>;
  readonly installPlugin: (payload: PluginInstallPayload) => Promise<unknown>;
  readonly removePlugin: (id: string) => Promise<unknown>;
  readonly exportCommunityImpact: (optIn: boolean) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify: (message: string, level: NoticeLevel) => void;
}

interface PluginRow {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly install: PluginInstallPayload;
}

interface PluginPanel {
  loadedCount: number;
  installedIds: Set<string>;
  installedCount: number;
  catalog: PluginRow[];
  catalogOffline: boolean;
}

interface BpftraceRow {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface CodexSnapshot {
  readonly root: ValueReader;
  readonly ansibleExport: string;
  readonly shellExport: string;
  plugins: PluginPanel;
  readonly bpftrace: readonly BpftraceRow[];
}

type CodexCommand =
  | { readonly action: 'refresh' }
  | { readonly action: 'baseline' }
  | { readonly action: 'updates' }
  | { readonly action: 'bpftrace'; readonly id: string }
  | { readonly action: 'install-plugin'; readonly payload: PluginInstallPayload; readonly freshAuth: true }
  | { readonly action: 'remove-plugin'; readonly id: string; readonly freshAuth: true }
  | { readonly action: 'export-ansible' }
  | { readonly action: 'export-shell' }
  | { readonly action: 'export-community' }
  | { readonly action: 'refresh-catalog' };

/**
 * Typed, bounded reads over the deliberately heterogeneous Codex snapshot.
 * Values have already passed cloneJsonRecord, so access cannot invoke getters,
 * preserve custom prototypes, contain cycles, or grow without a node cap.
 */
export class ValueReader {
  constructor(private readonly value: unknown) {}

  field(key: string): ValueReader {
    return new ValueReader(isJsonObject(this.value) ? this.value[key] : undefined);
  }

  list(key?: string, limit = 100): ValueReader[] {
    const value = key === undefined ? this.value : (isJsonObject(this.value) ? this.value[key] : undefined);
    return Array.isArray(value) ? value.slice(0, limit).map((row) => new ValueReader(row)) : [];
  }

  text(fallback = '', maxLength = 4_000): string {
    return typeof this.value === 'string' && this.value.trim() ? this.value.slice(0, maxLength) : fallback;
  }

  number(fallback: number | null = null): number | null {
    return typeof this.value === 'number' && Number.isFinite(this.value) ? this.value : fallback;
  }

  boolean(fallback = false): boolean {
    return typeof this.value === 'boolean' ? this.value : fallback;
  }

  exists(): boolean {
    return this.value !== undefined && this.value !== null;
  }
}

export function severity(value: string): Severity {
  return value === 'critical' || value === 'warning' || value === 'ok' ? value : 'unknown';
}

export function count(reader: ValueReader, key: string): number {
  return reader.list(key, 10_000).length;
}

export function safeInteger(value: number | null, fallback = 0): number {
  return value !== null && Number.isSafeInteger(value) ? value : fallback;
}

export function safePercent(value: number | null): number {
  return value === null ? 0 : Math.max(0, Math.min(100, value));
}

function parsePluginPanel(reader: ValueReader): PluginPanel {
  const installedIds = new Set(reader.list('installed', 200).flatMap((row) => {
    const id = asPluginId(row.field('id').text());
    return id ? [id] : [];
  }));
  const catalog = reader.list('catalog', 100).flatMap((row) => {
    const payload = asPluginInstallPayload({
      id: row.field('id').text(),
      url: row.field('url').text(),
      sha256: row.field('sha256').text(),
      capabilities: ['read-only'],
    });
    if (!payload) return [];
    return [{
      id: payload.id,
      name: row.field('name').text(payload.id, 300),
      version: row.field('version').text('?', 120),
      install: payload,
    }];
  });
  return {
    loadedCount: count(reader, 'loaded'),
    installedIds,
    installedCount: installedIds.size,
    catalog,
    catalogOffline: reader.field('catalogOffline').boolean(),
  };
}

function parseBpftrace(reader: ValueReader): BpftraceRow[] {
  return reader.list(undefined, 100).flatMap((row) => {
    const id = asBpftraceScriptId(row.field('id').text());
    const title = row.field('title').text('', 300);
    if (!id || !title) return [];
    return [{ id, title, description: row.field('description').text('', 1_000) }];
  });
}

export function parseCodexSnapshot(value: unknown): CodexSnapshot | null {
  const cloned = cloneJsonRecord(value, { maxDepth: 18, maxNodes: 100_000, maxStringLength: 65_536 });
  if (!cloned) return null;
  const root = new ValueReader(cloned);
  const selfImprovement = root.field('selfImprovement');
  return {
    root,
    ansibleExport: selfImprovement.field('ansiblePlaybookYaml').text('', 65_536),
    shellExport: selfImprovement.field('shellScript').text('', 65_536),
    plugins: parsePluginPanel(root.field('plugins')),
    bpftrace: parseBpftrace(root.field('bpftraceLibrary')),
  };
}

export function parsePluginCatalog(value: unknown): PluginPanel | null {
  const cloned = cloneJsonRecord(value, { maxDepth: 8, maxNodes: 5_000, maxStringLength: 8_192 });
  if (!cloned) return null;
  const reader = new ValueReader(cloned);
  const panel = parsePluginPanel(new ValueReader({
    catalog: isJsonObject(cloned) ? cloned.plugins : [],
    catalogOffline: reader.field('offline').boolean(),
  }));
  return panel;
}

const SIMPLE_CODEX_ACTIONS = new Set([
  'refresh', 'baseline', 'updates', 'export-community', 'refresh-catalog',
]);

export function parseCodexCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
  snapshot: CodexSnapshot | null,
): CodexCommand | null {
  if (typeof action !== 'string') return null;
  const build = CODEX_COMMAND_BUILDERS[action];
  return build ? build(data, snapshot) : null;
}

const CODEX_COMMAND_BUILDERS: Record<
  string,
  (data: Readonly<Record<string, string | undefined>>, snapshot: CodexSnapshot | null) => CodexCommand | null
> = {
  refresh: () => ({ action: 'refresh' }),
  baseline: () => ({ action: 'baseline' }),
  updates: () => ({ action: 'updates' }),
  'export-community': () => ({ action: 'export-community' }),
  'refresh-catalog': () => ({ action: 'refresh-catalog' }),
  'export-ansible': (_data, snapshot) => (snapshot?.ansibleExport ? { action: 'export-ansible' } : null),
  'export-shell': (_data, snapshot) => (snapshot?.shellExport ? { action: 'export-shell' } : null),
  bpftrace: (data) => {
    const id = asBpftraceScriptId(data.scriptId);
    return id ? { action: 'bpftrace', id } : null;
  },
  'remove-plugin': (data) => {
    const id = asPluginId(data.pluginId);
    return id ? { action: 'remove-plugin', id, freshAuth: true } : null;
  },
  'install-plugin': (data) => {
    const payload = asPluginInstallPayload({
      id: data.pluginId,
      url: data.pluginUrl,
      sha256: data.pluginSha,
      capabilities: ['read-only'],
    });
    return payload ? { action: 'install-plugin', payload, freshAuth: true } : null;
  },
};


export function mutationResult(value: unknown): { readonly success: boolean; readonly error: string } {
  return {
    success: isJsonObject(value) && value.success === true,
    error: isJsonObject(value) && typeof value.error === 'string' ? value.error.slice(0, 2_000) : '',
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : t('codexPluginInstallFailed');
}


export function badge(value: string): string {
  const level = severity(value);
  const css = level === 'critical' ? 'severity-critical' : level === 'warning' ? 'severity-warning' : 'severity-healthy';
  return `<span class="${css}">${escapeHtml(level)}</span>`;
}

