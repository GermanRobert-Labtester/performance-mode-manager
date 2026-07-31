// Core Codex HTML sections (sensors, clock, perf, resources, audit, drift…).
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  badge,
  count,
  safeInteger,
  safePercent,
  severity,
  type ValueReader,
} from './gui-codex-parse.js';

export function renderSensorsSection(d: ValueReader, parts: string[]): void {
  const sensors = d.field('sensors');
  const sensorRows = [
    ...sensors.list('hwmon', 40).flatMap((chip) => chip.list('sensors', 4).map((sensor) => {
      const kind = sensor.field('type').text();
      const suffix = kind === 'temp' ? ' m°C' : kind === 'fan' ? ' RPM' : '';
      return `<li class="severity-${severity(sensor.field('status').text())}">${escapeHtml(sensor.field('displayName').text('sensor'))}: ${sensor.field('value').number() ?? '—'}${suffix}</li>`;
    })),
    ...sensors.list('libsensors', 40).flatMap((chip) => chip.list('sensors', 3).map((sensor) => {
      const value = sensor.field('value').number();
      const display = value === null ? '—' : sensor.field('type').text() === 'temp' ? `${(value / 1_000).toFixed(1)} °C` : String(value);
      return `<li class="severity-${severity(sensor.field('status').text('ok'))}">${escapeHtml(sensor.field('displayName').text('sensor'))}: ${display}</li>`;
    })),
  ].join('');
  parts.push(section(t('codexSensors'), `
      <p>IIO: ${count(sensors, 'iio')} · hwmon: ${count(sensors, 'hwmon')} · libsensors: ${sensors.field('libsensorsAvailable').boolean() ? count(sensors, 'libsensors') : '—'}</p>
      <ul>${sensorRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
}

export function renderClockPerfSections(d: ValueReader, parts: string[]): void {
  const clock = d.field('clock');
  if (clock.field('available').boolean()) {
    const recommendations = clock.list('recommendations', 20).map((row) => `<li>${escapeHtml(row.text())}</li>`).join('');
    parts.push(section(t('codexClock'), `
        <p>Offset: ${clock.field('tracking').field('offsetMs').number()?.toFixed(1) ?? '—'} ms ${badge(clock.field('classification').field('level').text('unknown'))}</p>
        <p>Sources: ${clock.field('activity').field('online').number(0)}/${clock.field('activity').field('total').number(0)} online</p>
        <p class="sparkline" aria-label="clock offset trend">${escapeHtml(clock.field('sparkline').text())}</p>
        ${recommendations ? `<ul>${recommendations}</ul>` : ''}`));
  }

  const perf = d.field('perf');
  if (perf.exists()) {
    const pmu = perf.field('pmu');
    const thp = perf.field('thp');
    const hints = thp.list('hints', 20).map((row) => `<li>${escapeHtml(row.text())}</li>`).join('');
    parts.push(section(t('codexPerf'), `
        <p>IPC: ${pmu.field('metrics').field('ipc').number()?.toFixed(2) ?? '—'} ${badge(pmu.field('level').text('unknown'))}</p>
        <p>THP: ${escapeHtml(thp.field('level').text('unknown'))}</p>${hints ? `<ul>${hints}</ul>` : ''}`));
  }
}

export function renderResourceSections(d: ValueReader, parts: string[]): void {
  const resource = d.field('resourceLimits');
  const psi = resource.field('psi').exists() ? resource.field('psi') : d.field('psi');
  const fdRows = resource.list('fdAlerts', 5).map((row) =>
    `<li>PID ${safeInteger(row.field('pid').number())} ${escapeHtml(row.field('comm').text('unknown'))} — ${Math.round(safePercent((row.field('ratio').number(0) ?? 0) * 100))}%</li>`).join('');
  const leakRows = resource.list('leakCandidates', 3).map((row) =>
    `<li class="severity-warning">Leak ${escapeHtml(row.field('comm').text('unknown'))} PID ${safeInteger(row.field('pid').number())} (+${Math.round(safePercent((row.field('growth').number(0) ?? 0) * 100))}%)</li>`).join('');
  parts.push(section(t('codexResourceLimits'), `
      <p>FD alerts: ${count(resource, 'fdAlerts')} · leaks: ${count(resource, 'leakCandidates')} · limit mismatches: ${count(resource, 'limitMismatches')}</p>
      <p>PSI I/O avg10: ${psi.field('io').field('avg10').number()?.toFixed(1) ?? '—'}%</p>
      <ul>${fdRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul><ul>${leakRows}</ul>`));

  const audit = d.field('auditRules');
  if (audit.list('executables').length) {
    parts.push(section(t('codexAudit'), `<p>${escapeHtml(t('codexAuditRules', { count: safeInteger(audit.field('ruleCount').number()) }))}</p>
        <ul>${audit.list('executables', 5).map((row) => `<li>${escapeHtml(row.field('executable').text())} — ${safeInteger(row.field('count').number())}</li>`).join('')}</ul>`));
  }

  const timers = d.field('timers');
  if (timers.list('conflicts').length) {
    parts.push(section(t('codexTimers'), `<ul>${timers.list('conflicts', 4).map((row) =>
      `<li class="severity-${severity(row.field('severity').text('warning'))}">${escapeHtml(row.list('units', 20).map((unit) => unit.text()).join(', '))} — ${escapeHtml(row.field('reason').text())}</li>`).join('')}</ul>`));
  }
}

export function renderDriftCrashSections(d: ValueReader, parts: string[]): void {
  const drift = d.field('configDrift');
  const sysctl = drift.field('sysctl');
  const uncommitted = drift.field('etckeeper').field('uncommitted');
  const sysctlRows = sysctl.list('changed', 4).map((row) => `<li>${escapeHtml(row.field('key').text())} → ${escapeHtml(row.field('after').text(String(row.field('after').number() ?? '')))}${row.field('source').text() ? ` <span class="monitor-hint">(${escapeHtml(row.field('source').text())})</span>` : ''}</li>`).join('');
  parts.push(section(t('codexConfigDrift'), `
      <p>sysctl drift: ${count(sysctl, 'changed')} changes · provenance keys: ${safeInteger(sysctl.field('provenanceCount').number())}</p><ul>${sysctlRows}</ul>
      ${uncommitted.field('hasUncommitted').boolean() ? `<p class="severity-warning">${escapeHtml(t('codexEtcUncommitted', { count: safeInteger(uncommitted.field('total').number()) }))}</p>` : ''}
      <button type="button" class="action-btn" data-codex-action="baseline">${escapeHtml(t('codexSaveBaseline'))}</button>`));

  const crashes = d.field('crashes');
  const crashRows = crashes.list('entries', 4).map((row) => {
    const actions = row.list('actions', 2).map((action) => action.field('label').text()).filter(Boolean).join(' · ');
    const name = row.field('summary').text(row.field('signature').text('crash'));
    return `<li>${escapeHtml(name)} ×${safeInteger(row.field('count').number(), 1)}${actions ? ` — ${escapeHtml(actions)}` : ''}</li>`;
  }).join('');
  const oops = crashes.field('oopsMatch');
  parts.push(section(t('codexCrashes'), `<p>Signatures: ${crashes.list('entries').length || crashes.list('timeline').length}</p>
      ${oops.field('matched').boolean() ? `<p class="severity-critical">${escapeHtml(oops.field('pattern').field('description').text(oops.field('recommendation').text()))}</p>` : ''}
      <ul>${crashRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));

  const correlation = d.field('thermal').field('lastCorrelation');
  if (correlation.exists()) {
    const hits = correlation.list('journalHits', 3).map((row) => `<li>${escapeHtml(row.field('message').text())}</li>`).join('');
    parts.push(section(t('codexThermal'), `<p>${escapeHtml(correlation.field('narrative').text())}</p>${hits ? `<ul>${hits}</ul>` : ''}`));
  }

  const tree = d.field('serviceGraph').list('treeAscii', 12).map((row) => row.text());
  if (tree.length) parts.push(section(t('codexServiceGraph'), `<pre class="codex-tree">${escapeHtml(tree.join('\n'))}</pre>`));

  const listeners = d.field('network').list('listeners', 6);
  if (listeners.length) {
    parts.push(section(t('codexListeners'), `<ul>${listeners.map((row) =>
      `<li>:${safeInteger(row.field('port').number()) || '?'} ${escapeHtml(row.field('comm').text('unknown'))} (PID ${safeInteger(row.field('pid').number()) || '—'})</li>`).join('')}</ul>`));
  }
}
