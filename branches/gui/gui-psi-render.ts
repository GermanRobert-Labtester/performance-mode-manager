import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import { renderSparkline } from '../shared/monitoring/advanced-tuning-intelligence.js';
import {
  RESOURCES,
  badge,
  button,
  psiLevelToSeverity,
  psiSparklineSeries,
} from './gui-psi-parse.js';
import type { PsiSnapshot } from './gui-psi-parse.js';


export function renderLiveDashboard(data: PsiSnapshot): string {
    const system = data?.system;
    if (!system) return '';
    const history = data?.history ?? [];
    const rows = RESOURCES.map(resource => {
      const row = system[resource];
      const someSeries = psiSparklineSeries(history, resource, 'some');
      const fullSeries = psiSparklineSeries(history, resource, 'full');
      return `<li>${badge(psiLevelToSeverity(row.level))} <strong>${escapeHtml(resource)}</strong>
        some avg10=${row.some?.avg10?.toFixed(2) ?? '—'}%
        full avg10=${row.full?.avg10?.toFixed(2) ?? '—'}%
        <div class="monitor-hint">some: <code>${escapeHtml(renderSparkline(someSeries, 40))}</code></div>
        <div class="monitor-hint">full: <code>${escapeHtml(renderSparkline(fullSeries, 40))}</code></div>
      </li>`;
    }).join('');
    const bottleneck = system.bottleneck
      ? `<p>${badge('warning')} ${escapeHtml(t('psiBottleneck'))}: ${escapeHtml(system.bottleneck)}</p>`
      : `<p>${badge('healthy')} ${escapeHtml(t('psiNominal'))}</p>`;
    return section(t('psiLiveTitle'), `<ul class="adv-list">${rows}</ul>${bottleneck}`);
  }

export function renderSlices(data: PsiSnapshot): string {
    const slices = data?.slices ?? [];
    if (!slices.length) return '';
    const rows = slices.map(slice => {
      const memory = slice.memory?.some?.avg10;
      return `<li>${badge(psiLevelToSeverity(slice.level))} ${escapeHtml(slice.label)} — mem some ${memory?.toFixed(2) ?? '—'}%</li>`;
    }).join('');
    return section(t('psiSlicesTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderFlatpak(data: PsiSnapshot): string {
    const apps = data?.flatpak ?? [];
    if (!apps.length) return section(t('psiFlatpakTitle'), `<p class="monitor-hint">${escapeHtml(t('psiFlatpakNone'))}</p>`);
    const rows = apps.slice(0, 10).map(app =>
      `<li>${badge(psiLevelToSeverity(app.level))} ${escapeHtml(app.appId ?? app.name)} — peak ${app.peakAvg10?.toFixed(2) ?? '—'}%</li>`
    ).join('');
    return section(t('psiFlatpakTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderCgroups(data: PsiSnapshot): string {
    const cgroups = data?.cgroups ?? [];
    if (!cgroups.length) return '';
    const rows = cgroups.slice(0, 10).map(cgroup =>
      `<li>${badge(psiLevelToSeverity(cgroup.level))} <code>${escapeHtml(cgroup.name)}</code> ${cgroup.peakAvg10?.toFixed(2) ?? '—'}%</li>`
    ).join('');
    return section(t('psiCgroupTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderAnomalies(data: PsiSnapshot): string {
    const anomalies = data?.anomalies ?? [];
    const advice = data?.triggerAdvice ?? [];
    if (!anomalies.length && !advice.length) {
      return section(t('psiBaselineTitle'), `
        <p class="monitor-hint">${escapeHtml(t('psiBaselineHint'))}</p>
        ${button(t('psiUpdateBaseline'), 'baseline')}
      `);
    }
    const anomalyRows = anomalies.map(anomaly =>
      `<li>${badge(anomaly.severity)} ${anomaly.resource} ${anomaly.metric} ${anomaly.current.toFixed(1)}% (p99 ${anomaly.baselineP99.toFixed(1)}%)</li>`
    ).join('');
    const adviceRows = advice.slice(0, 4).map(row =>
      `<li>${row.resource} ${row.metric}: ${row.recommendedPct}% — ${escapeHtml(row.reason)}</li>`
    ).join('');
    return section(t('psiBaselineTitle'), `
      ${anomalies.length ? `<ul class="adv-list">${anomalyRows}</ul>` : ''}
      ${advice.length ? `<p>${escapeHtml(t('psiTriggerAdvice'))}</p><ul class="adv-list">${adviceRows}</ul>` : ''}
      ${button(t('psiUpdateBaseline'), 'baseline')}
    `);
  }

export function renderTriggers(data: PsiSnapshot): string {
    const triggers = data?.triggers ?? [];
    const rows = triggers.map(trigger => {
      const state = trigger.enabled ? badge('healthy') : badge('info');
      const toggle = button(trigger.enabled ? t('psiDisable') : t('psiEnable'), 'toggle-trigger', `data-id="${escapeHtml(trigger.id)}"`);
      return `<li>${state} ${escapeHtml(trigger.id)}: ${trigger.resource} ${trigger.metric} ≥${trigger.thresholdPct}% → ${escapeHtml(trigger.action)} ${toggle}</li>`;
    }).join('');
    const remediations = [
      button(t('psiRemRenice'), 'remediate', 'data-remediation="renice_background"'),
      button(t('psiRemIonice'), 'remediate', 'data-remediation="ionice_idle"'),
      button(t('psiRemDropCache'), 'remediate', 'data-remediation="drop_caches"'),
      button(t('psiRemOomd'), 'remediate', 'data-remediation="oomd_kill"'),
    ].join(' ');
    return section(t('psiTriggersTitle'), `
      <ul class="adv-list">${rows}</ul>
      <p>${escapeHtml(t('psiRemediation'))}</p>
      <div class="adv-workload-row">${remediations}</div>
    `);
  }

export function renderCorrelation(data: PsiSnapshot): string {
    const events = data?.kernelCorrelation ?? [];
    const snapshots = data?.snapshots ?? [];
    const eventRows = events.slice(0, 6).map(event =>
      `<li>${badge('warning')} [${escapeHtml(event.kind)}] ${escapeHtml(event.message)}</li>`
    ).join('');
    const snapshotRows = snapshots.slice(0, 3).map(snapshot =>
      `<li>${new Date(snapshot.capturedAt).toLocaleString()} — top mem: ${escapeHtml(snapshot.topMemory[0]?.name ?? '—')}</li>`
    ).join('');
    return section(t('psiCorrelationTitle'), `
      ${events.length ? `<ul class="adv-list">${eventRows}</ul>` : `<p class="monitor-hint">${escapeHtml(t('psiNoCorrelation'))}</p>`}
      ${snapshots.length ? `<p>${escapeHtml(t('psiSnapshots'))}</p><ul class="adv-list">${snapshotRows}</ul>` : ''}
    `);
  }

export function renderPsiHtml(data: PsiSnapshot): string {
  return `
      <div class="adv-toolbar"><button type="button" class="action-btn" data-psi-refresh>${escapeHtml(t('psiRefresh'))}</button></div>
      <p class="monitor-hint">${escapeHtml(data.note)}</p>
      ${renderLiveDashboard(data)}
      ${renderSlices(data)}
      ${renderFlatpak(data)}
      ${renderCgroups(data)}
      ${renderAnomalies(data)}
      ${renderTriggers(data)}
      ${renderCorrelation(data)}
    `;
}
