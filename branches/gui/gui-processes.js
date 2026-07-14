// The process list, rendered once and used in two places: the Processes tab and
// the System Monitor's Split View. Ranking lives in shared/process-views.js, so
// the GUI and the TUI can never disagree about what "Top 20 by Priority" means.

import { PROCESS_VIEWS, selectProcesses } from '../shared/process-views.js';
import { formatBytes } from '../shared/format.js';
import { escapeHtml, truncate, programName } from './gui-dom.js';

export function renderProcessModes(activeView) {
  return PROCESS_VIEWS.map(view => `
    <button type="button"
            class="sort-btn${view.id === activeView ? ' active' : ''}"
            data-process-view="${view.id}"
            aria-pressed="${view.id === activeView}">${escapeHtml(view.label)}</button>
  `).join('');
}

function processRow(proc, metric, killable) {
  // Real-time processes have no nice value at all; printing the sort sentinel
  // would be a lie, so they say what they actually are.
  const nice = proc.realtime ? 'RT' : String(proc.nice);
  // The column the list is ranked by gets the accent, so it is never a mystery
  // which number decided this order.
  const rank = key => `process-metric${metric === key ? ' is-ranked' : ''}`;

  return `
    <div class="process-item" data-pid="${proc.pid}">
      <div class="item-info">
        <span class="item-name">${escapeHtml(programName(proc.name))}</span>
        <span class="item-description">
          PID ${proc.pid} · ${escapeHtml(proc.user ?? '?')} · ${escapeHtml(truncate(proc.name, 64))}
        </span>
      </div>
      <div class="process-metrics">
        <span class="${rank('cpu')}"><em>CPU</em>${proc.cpu.toFixed(1)}%</span>
        <span class="${rank('ram')}"><em>RAM</em>${formatBytes(proc.rss)}</span>
        <span class="${rank('priority')}"><em>NICE</em>${nice}</span>
      </div>
      ${killable
        ? `<button type="button" class="action-btn" data-action="kill" data-pid="${proc.pid}">Kill</button>`
        : ''}
    </div>
  `;
}

export function renderProcessListOnly(processes, viewId, { killable = true } = {}) {
  const sections = selectProcesses(processes, viewId);
  if (sections.every(section => section.rows.length === 0)) {
    return '<div class="loading">No matching processes found</div>';
  }
  return sections.map(section => `
    <section class="process-section">
      <h4 class="process-section-title">${escapeHtml(section.title)}</h4>
      ${section.rows.map(proc => processRow(proc, section.metric, killable)).join('')}
    </section>
  `).join('');
}

export function syncProcessModeButtons(container, activeView) {
  if (!container) return;
  container.querySelectorAll('[data-process-view]').forEach(btn => {
    const active = btn.dataset.processView === activeView;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

export function renderProcessPanel(processes, viewId, { killable = true } = {}) {
  const sections = selectProcesses(processes, viewId);
  if (sections.every(section => section.rows.length === 0)) {
    return '<div class="loading">No matching processes found</div>';
  }

  // Combined renders two titled sections; the single-criterion views render one.
  // Titling both keeps the markup identical either way.
  return sections.map(section => `
    <section class="process-section">
      <h4 class="process-section-title">${escapeHtml(section.title)}</h4>
      ${section.rows.map(proc => processRow(proc, section.metric, killable)).join('')}
    </section>
  `).join('');
}
