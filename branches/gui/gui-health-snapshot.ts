import { escapeHtml } from './gui-dom.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';
import { isJsonObject } from '../shared/safe-json.js';
import {
  asCoredumpConfPatch,
  asDnsDotProvider,
  asJournalMaxUse,
  asJournalVacuumSize,
  asPackageCacheCategory,
  asUsbSysfsPath,
} from '../shared/ipc-contracts/system-health.js';
import { textValue } from './renderer-contracts.js';
import type {
  HealthCommand,
  HealthSnapshot,
  Severity,
} from './gui-health-parse.js';

export { parseHealthSnapshot } from './gui-health-snapshot-body.js';

function vacuumJournalCommand(data: Readonly<Record<string, string | undefined>>): HealthCommand | null {
  const size = asJournalVacuumSize(data.size);
  return size ? { action: 'vacuum-journal', size, freshAuth: true } : null;
}

function journalMaxCommand(data: Readonly<Record<string, string | undefined>>): HealthCommand | null {
  const value = asJournalMaxUse(data.value);
  return value ? { action: 'journal-max', value, freshAuth: true } : null;
}

function usbToggleCommand(data: Readonly<Record<string, string | undefined>>): HealthCommand | null {
  const path = asUsbSysfsPath(data.path);
  const enableOk = data.enable === '0' || data.enable === '1';
  if (!path || !enableOk) return null;
  return { action: 'usb-toggle', path, enabled: data.enable === '1', freshAuth: false };
}

function coredumpConfCommand(): HealthCommand | null {
  const patch = asCoredumpConfPatch({ MaxUse: '1G', KeepFree: '2G' });
  return patch ? { action: 'coredump-conf', patch, freshAuth: true } : null;
}

function cleanCacheCommand(data: Readonly<Record<string, string | undefined>>): HealthCommand | null {
  const category = asPackageCacheCategory(data.category);
  return category ? { action: 'clean-cache', category, freshAuth: true } : null;
}

function applyDotCommand(data: Readonly<Record<string, string | undefined>>): HealthCommand | null {
  const provider = asDnsDotProvider(data.provider);
  return provider ? { action: 'apply-dot', provider, freshAuth: true } : null;
}

export function parseHealthCommand(
  action: unknown,
  data: Readonly<Record<string, string | undefined>>,
  snapshot: HealthSnapshot | null,
): HealthCommand | null {
  if (typeof action !== 'string') return null;
  if (action === 'purge-coredump') return { action: 'purge-coredump', freshAuth: true };
  if (action === 'install-motd') {
    return snapshot?.motdPreview
      ? { action: 'install-motd', script: snapshot.motdPreview, freshAuth: false }
      : null;
  }
  const handlers: Record<string, () => HealthCommand | null> = {
    'vacuum-journal': () => vacuumJournalCommand(data),
    'journal-max': () => journalMaxCommand(data),
    'usb-toggle': () => usbToggleCommand(data),
    'coredump-conf': () => coredumpConfCommand(),
    'clean-cache': () => cleanCacheCommand(data),
    'apply-dot': () => applyDotCommand(data),
  };
  return handlers[action]?.() ?? null;
}

export function badge(level: Severity): string {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

export function button(label: string, action: string, attrs = ''): string {
  return `<button type="button" class="action-btn" data-hl-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(1)} ${units[unit]}`;
}

export function actionResult(value: unknown): { readonly success: boolean; readonly error: string | null } {
  return isJsonObject(value)
    ? { success: value.success === true, error: textValue(value.error) }
    : { success: false, error: null };
}
