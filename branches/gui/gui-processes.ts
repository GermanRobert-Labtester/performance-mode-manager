// The process list, rendered once and used in two places: the Processes tab and
// the System Monitor's Split View. Ranking lives in shared/process-views.js, so
// the GUI and the TUI can never disagree about what "Top 20 by Priority" means.

import {
  PROCESS_VIEWS,
  selectProcesses,
  type ProcessMetric,
  type ProcessSection,
  type ProcessViewId,
} from '../shared/process-views.js';
import { formatBytes, truncate } from '../shared/format.js';
import { escapeHtml, programName } from './gui-dom.js';
import { t } from './i18n.js';
import { finiteNumber } from './renderer-contracts.js';

interface RenderProcess {
  readonly pid: number;
  readonly name: string;
  readonly user: string;
  readonly rss: number;
  readonly cpu: number;
  readonly nice: number;
  readonly realtime: boolean;
  readonly killable: boolean;
}

interface RenderProcessOptions {
  readonly killable?: boolean;
}


function normalizeProcesses(value: unknown): RenderProcess[] {
  if (!Array.isArray(value)) return [];
  const processes: RenderProcess[] = [];
  for (const candidate of value) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) continue;
    const row = candidate as Record<string, unknown>;
    const pid = finiteNumber(row.pid, -1);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const realtime = row.realtime === true;
    processes.push({
      pid,
      name: typeof row.name === 'string' && row.name ? row.name : '?',
      user: typeof row.user === 'string' && row.user ? row.user : '?',
      rss: Math.max(0, finiteNumber(row.rss)),
      cpu: Math.max(0, finiteNumber(row.cpu)),
      nice: finiteNumber(row.nice, realtime ? -21 : 0),
      realtime,
      killable: row.killable !== false,
    });
  }
  return processes;
}

export function renderProcessModes(activeView: unknown): string {
  const buttons = PROCESS_VIEWS.map(view => `
    <button type="button"
            class="sort-btn${view.id === activeView ? ' active' : ''}"
            data-process-view="${view.id}"
            role="button"
            aria-pressed="${view.id === activeView}">${escapeHtml(view.label)}</button>
  `).join('');
  return `<div class="process-mode-group" role="group" aria-label="${escapeHtml(t('processSortView'))}">${buttons}</div>`;
}

function normalizeSections(
  sections: readonly ProcessSection<RenderProcess>[] | null | undefined,
): ProcessSection<RenderProcess>[] {
  // Defensive: selectProcesses should always return sections, but malformed or
  // partial IPC payloads must not crash .filter/.map chains.
  return (Array.isArray(sections) ? sections : [])
    .filter((section): section is ProcessSection<RenderProcess> => Boolean(section) && Array.isArray(section.rows))
    .map(section => ({
      ...section,
      rows: section.rows.filter(proc => proc && Number.isFinite(proc.pid))
    }));
}

function hasRenderableRows(sections: readonly ProcessSection<RenderProcess>[]): boolean {
  for (const section of sections) {
    if (section.rows.length > 0) return true;
  }
  return false;
}

function renderSectionsHtml(
  sections: readonly ProcessSection<RenderProcess>[],
  killable: boolean,
): string {
  // Build once: avoid nested template + repeated join work on large lists.
  const parts: string[] = [];
  let sectionIndex = 0;
  for (const section of sections) {
    if (section.rows.length === 0) continue;
    const titleId = `process-section-title-${sectionIndex++}`;
    const rows: string[] = [];
    for (const proc of section.rows) {
      rows.push(processRow(proc, section.metric, killable));
    }
    parts.push(`
    <section class="process-section" aria-labelledby="${titleId}">
      <h4 class="process-section-title" id="${titleId}">${escapeHtml(section.title)}</h4>
      <div role="list" aria-labelledby="${titleId}">${rows.join('')}</div>
    </section>`);
  }
  return parts.join('');
}

function processRow(proc: RenderProcess, metric: ProcessMetric, killable: boolean): string {
  // Real-time processes have no nice value at all; printing the sort sentinel
  // would be a lie, so they say what they actually are.
  const cpu = Number.isFinite(proc.cpu) ? proc.cpu : 0;
  const nice = proc.realtime ? 'RT' : String(Number.isFinite(proc.nice) ? proc.nice : 0);
  const shortName = programName(proc.name);
  const user = proc.user ?? '?';
  const ram = formatBytes(proc.rss);
  // The column the list is ranked by gets the accent, so it is never a mystery
  // which number decided this order.
  const rank = (key: ProcessMetric): string => `process-metric${metric === key ? ' is-ranked' : ''}`;
  const label = `${shortName}, PID ${proc.pid}, ${user}, CPU ${cpu.toFixed(1)}%, RAM ${ram}, NICE ${nice}`;

  return `
    <div class="process-item" data-pid="${proc.pid}" role="listitem" aria-label="${escapeHtml(label)}">
      <div class="item-info">
        <span class="item-name">${escapeHtml(shortName)}</span>
        <span class="item-description">
          PID ${proc.pid} · ${escapeHtml(user)} · ${escapeHtml(truncate(proc.name, 64))}
        </span>
      </div>
      <div class="process-metrics" role="group" aria-label="${escapeHtml(t('processMetrics'))}">
        <span class="${rank('cpu')}" aria-label="CPU ${cpu.toFixed(1)}%"><em aria-hidden="true">CPU</em>${cpu.toFixed(1)}%</span>
        <span class="${rank('ram')}" aria-label="RAM ${escapeHtml(ram)}"><em aria-hidden="true">RAM</em>${escapeHtml(ram)}</span>
        <span class="${rank('priority')}" aria-label="NICE ${escapeHtml(nice)}"><em aria-hidden="true">NICE</em>${escapeHtml(nice)}</span>
      </div>
      ${killable && proc.killable !== false
        ? `<button type="button" class="action-btn" data-action="kill" data-pid="${proc.pid}" aria-label="${escapeHtml(`${t('kill')} ${shortName} (PID ${proc.pid})`)}">${escapeHtml(t('kill'))}</button>`
        : ''}
    </div>
  `;
}

export function renderProcessListOnly(
  processes: unknown,
  viewId: unknown,
  { killable = true }: RenderProcessOptions = {},
): string {
  const sections = normalizeSections(selectProcesses(normalizeProcesses(processes), viewId));
  if (!hasRenderableRows(sections)) {
    return `<div class="loading">${t('noMatchingProcesses')}</div>`;
  }
  return renderSectionsHtml(sections, killable);
}

export function syncProcessModeButtons(container: ParentNode | null | undefined, activeView: unknown): void {
  if (!container) return;
  container.querySelectorAll('[data-process-view]').forEach(btn => {
    if (!(btn instanceof HTMLElement)) return;
    const active = btn.dataset.processView === activeView;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

export function renderProcessPanel(
  processes: unknown,
  viewId: ProcessViewId | unknown,
  { killable = true }: RenderProcessOptions = {},
): string {
  const sections = normalizeSections(selectProcesses(normalizeProcesses(processes), viewId));
  if (!hasRenderableRows(sections)) {
    return `<div class="loading">${t('noMatchingProcesses')}</div>`;
  }

  // Combined renders two titled sections; the single-criterion views render one.
  // Titling both keeps the markup identical either way.
  return renderSectionsHtml(sections, killable);
}
