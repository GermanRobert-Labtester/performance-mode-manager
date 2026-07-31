// Governance panel HTML rendering.
import { escapeHtml, programName } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { t } from './i18n.js';
import { actionButton } from './gui-governance-parse.js';
import type { ConfigSnapshot, GovernanceSnapshot } from './gui-governance-parse.js';

export function renderLimitControlsHtml(
  data: GovernanceSnapshot | null,
  selectedPid: number | null,
): string {
  const selected = data?.processes.ranked.find((process) => process.pid === selectedPid);
  if (!selected) return '';
  return `
      <div class="gov-limit-panel">
        <h4>${escapeHtml(t('govCgroupLimits'))}: ${escapeHtml(programName(selected.name))} (pid ${selected.pid})</h4>
        <label>${escapeHtml(t('govCpuCores'))}
          <input type="range" min="0.5" max="8" step="0.5" value="2" data-gov-slider="cpu" />
          <span data-gov-slider-value="cpu">2</span>
        </label>
        <label>${escapeHtml(t('govMemoryMb'))}
          <input type="range" min="512" max="16384" step="512" value="4096" data-gov-slider="mem" />
          <span data-gov-slider-value="mem">4096</span> MB
        </label>
        ${actionButton(t('govApplyLimits'), 'apply-limits')}
        ${actionButton(t('govClearLimit'), 'clear-limits')}
      </div>`;
}

export function renderGovernancePanel(
  root: HTMLElement,
  data: GovernanceSnapshot,
  snapshots: readonly ConfigSnapshot[],
  selectedPid: number | null,
): void {
  const processes = data.processes.ranked.slice(0, 15).map((process) => `
      <div class="service-item">
        <button type="button" class="action-btn" data-gov-select-pid="${process.pid}">
          ${escapeHtml(programName(process.name))}
        </button>
        <span class="item-description">
          pid ${process.pid} · impact ${process.impactScore?.toFixed(1) ?? '—'}
          · cpu ${process.cpu?.toFixed(1) ?? '—'}% · ${formatBytes(process.rssBytes || process.rss)}
          ${process.hiddenTax ? ` · ${escapeHtml(t('govHiddenTax'))}` : ''}
        </span>
      </div>`).join('');

  const flatpak = data.flatpak.running.slice(0, 8).map((app) => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(app.appId)}</span>
        <span class="item-description">${formatBytes(app.memoryBytes)} · impact ${app.impactScore?.toFixed(1) ?? '—'}</span>
      </div>`).join('');

  const { audit, selinux } = data.security;
  const snapshotRows = snapshots.slice(0, 5).map((snapshot) => `
      <div class="service-item">
        <span class="item-name">${new Date(snapshot.capturedAt).toLocaleString()}</span>
        <span class="item-description">${escapeHtml(snapshot.label ?? snapshot.id)}</span>
        ${actionButton(t('govRollback'), 'rollback', `data-snapshot-id="${escapeHtml(snapshot.id)}"`)}
      </div>`).join('');

  root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-gov-refresh>${escapeHtml(t('govRefresh'))}</button>
        ${actionButton(t('govHealthReport'), 'health-report')}
        ${actionButton(t('govRunBenchmark'), 'benchmark')}
      </div>
      <section class="intel-section"><h3>${escapeHtml(t('govImpactTitle'))}</h3>
        <div class="services-list">${processes || `<p>${escapeHtml(t('govNoProcesses'))}</p>`}</div>
        ${renderLimitControlsHtml(data, selectedPid)}
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govFlatpakTitle'))}</h3>
        <div class="services-list">${flatpak || `<p>${escapeHtml(t('govNoFlatpak'))}</p>`}</div>
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govSecurityTitle'))}</h3>
        <p class="monitor-hint">auditd: ${audit.active ? t('intelActive') : t('intelInactive')}${audit.cpuPercent !== null ? ` · ${audit.cpuPercent.toFixed(1)}% CPU` : ''}</p>
        <p class="monitor-hint">SELinux: ${escapeHtml(selinux.mode)} · ${selinux.denialsPerHour?.toFixed(0) ?? '0'} denials/h</p>
      </section>
      <section class="intel-section"><h3>${escapeHtml(t('govSnapshotsTitle'))}</h3>
        <div class="services-list">${snapshotRows || `<p>${escapeHtml(t('govNoSnapshots'))}</p>`}</div>
      </section>`;
  root.setAttribute('aria-busy', 'false');
}
