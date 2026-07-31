import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  badge,
  button,
  isWatchdogKey,
} from './gui-stability-parse.js';
import type { StabilitySnapshot } from './gui-stability-parse.js';


export function renderAlerts(data: StabilitySnapshot): string {
    const alerts = data?.alerts ?? [];
    if (!alerts.length) return section(t('stAlertsTitle'), `<p>${badge('healthy')} ${escapeHtml(t('stNoAlerts'))}</p>`);
    return section(t('stAlertsTitle'), `<ul class="adv-list">${alerts.map(alert => `<li>${badge('warning')} ${escapeHtml(alert)}</li>`).join('')}</ul>`);
  }

export function renderWatchdog(data: StabilitySnapshot): string {
    const watchdog = data?.watchdog;
    if (!watchdog) return '';
    const rows = watchdog.values.map(value => {
      const recommendation = watchdog.recommendations.find(row => row.key === value.key);
      const mismatch = recommendation !== undefined && value.current !== null && value.current !== recommendation.recommended;
      const apply = mismatch && isWatchdogKey(value.key)
        ? button(t('stApplyRecommended'), 'watchdog', `data-key="${escapeHtml(value.key)}" data-value="${recommendation.recommended}"`)
        : '';
      return `<li>${badge(mismatch ? 'warning' : 'healthy')} <code>${escapeHtml(value.key)}</code>=${value.current ?? '—'}
        ${recommendation ? `→ ${recommendation.recommended}` : ''} ${apply}</li>`;
    }).join('');
    const hardware = watchdog.hardware;
    return section(t('stWatchdogTitle'), `
      <p>${badge(hardware.devWatchdog ? 'healthy' : 'info')} /dev/watchdog ${hardware.devWatchdog ? 'present' : 'absent'}
        · sp5100_tco ${hardware.sp5100Loaded ? 'loaded' : 'not loaded'}</p>
      <ul class="adv-list">${rows}</ul>
      <p class="monitor-hint">${escapeHtml(watchdog.systemdNote)}</p>
      ${button(t('stSystemdWatchdog'), 'systemd-wdt')}
    `);
  }

export function renderPanic(data: StabilitySnapshot): string {
    const panel = data?.panicKdump;
    if (!panel) return '';
    const panicRows = panel.panic.map(row => `<li><code>${escapeHtml(row.key)}</code>=${row.current ?? '—'}</li>`).join('');
    return section(t('stPanicTitle'), `
      <ul class="adv-list">${panicRows}</ul>
      <p>${badge(panel.kdumpOperational ? 'healthy' : 'warning')} kdump ${panel.kdumpOperational ? 'operational' : 'not ready'}</p>
      ${button(t('stPanicOnOops'), 'panic', 'data-key="panic_on_oops" data-value="1"')}
    `);
  }

export function renderOom(data: StabilitySnapshot): string {
    const oom = data?.oom;
    if (!oom) return '';
    const events = oom.events.slice(0, 8).map(event => `<li>${escapeHtml(event.comm)} pid ${event.pid}</li>`).join('');
    return section(t('stOomTitle'), `
      <p>PSI: ${escapeHtml(oom.psiLevel)}</p>
      <ul class="adv-list">${events || `<li>${escapeHtml(t('stOomNone'))}</li>`}</ul>
      ${oom.suggestion ? `<p class="monitor-hint">${escapeHtml(oom.suggestion)}</p>` : ''}
    `);
  }

export function renderHung(data: StabilitySnapshot): string {
    const hung = data?.hung;
    const tasks = (hung?.tasks ?? []).slice(0, 6).map(task =>
      `<li>${badge('critical')} ${escapeHtml(task.comm)} pid ${task.pid} · ${task.seconds}s</li>`).join('');
    return section(t('stHungTitle'), `
      <p>timeout=${hung?.timeoutSecs ?? '—'}s</p>
      <ul class="adv-list">${tasks || `<li>${escapeHtml(t('stHungNone'))}</li>`}</ul>
      <p class="monitor-hint">${escapeHtml(hung?.note ?? '')}</p>
    `);
  }

export function renderScheduler(data: StabilitySnapshot): string {
    const scheduler = data?.scheduler;
    if (!scheduler) return '';
    const tunables = scheduler.tunables.map(tunable =>
      `<li><code>${escapeHtml(tunable.key)}</code> ${tunable.current ?? '—'} ns</li>`).join('');
    const presets = scheduler.presets.map(preset =>
      button(preset.label, 'scheduler-preset', `data-preset="${preset.id}"`)).join(' ');
    return section(t('stSchedulerTitle'), `
      <p>${escapeHtml(t('stSchedulerEngine'))}: ${escapeHtml(scheduler.scheduler)}</p>
      <ul class="adv-list">${tunables}</ul>
      <div class="adv-workload-row">${presets}</div>
    `);
  }

export function renderPriorities(data: StabilitySnapshot): string {
    const priorities = data?.priorities;
    if (!priorities) return '';
    const mismatches = priorities.audited.filter(row => row.mismatch).slice(0, 8);
    const rows = mismatches.map(row => {
      const rule = row.rule;
      const niceButton = rule ? button(t('stFixNice'), 'nice', `data-pid="${row.pid}" data-nice="${rule.nice}"`) : '';
      const ioButton = rule ? button(t('stFixIo'), 'ionice',
        `data-pid="${row.pid}" data-class="${rule.ioniceClass}" data-level="${rule.ioniceLevel}"`) : '';
      return `<li>${badge('warning')} ${escapeHtml(row.name)} nice=${row.nice} · ${escapeHtml(rule?.label ?? '—')} ${niceButton} ${ioButton}</li>`;
    }).join('');
    const highCpu = priorities.highCpu.slice(0, 4).map(process =>
      `<li>${escapeHtml(process.name)} ${process.cpu.toFixed(0)}% CPU
        ${priorities.cpulimitAvailable ? button(t('stCap70'), 'cpulimit', `data-pid="${process.pid}" data-limit="70"`) : ''}</li>`
    ).join('');
    return section(t('stPriorityTitle'), `
      <ul class="adv-list">${rows || `<li>${escapeHtml(t('stPriorityOk'))}</li>`}</ul>
      ${highCpu ? `<p>${escapeHtml(t('stHighCpu'))}</p><ul class="adv-list">${highCpu}</ul>` : ''}
    `);
  }

export function renderCstates(data: StabilitySnapshot): string {
    const cstates = data?.cstates;
    const states = (cstates?.states ?? []).slice(0, 6).map(state =>
      `<li>${escapeHtml(state.name)} ${state.residencyPct?.toFixed(1) ?? '—'}%</li>`).join('');
    const issues = (cstates?.issues ?? []).map(issue => `<li>${badge('warning')} ${escapeHtml(issue)}</li>`).join('');
    return section(t('stCstateTitle'), `<ul class="adv-list">${states}</ul><ul class="adv-list">${issues}</ul>`);
  }

export function renderPower(data: StabilitySnapshot): string {
    const power = data?.power;
    const conflicts = (power?.conflicts ?? []).map(conflict =>
      `<li>${badge('critical')} ${escapeHtml(conflict.a)} + ${escapeHtml(conflict.b)}</li>`).join('');
    const active = power?.active.join(', ') || 'none';
    return section(t('stPowerConflictTitle'), `
      <p>${escapeHtml(t('stPowerActive'))}: ${escapeHtml(active)}</p>
      <ul class="adv-list">${conflicts || `<li>${badge('healthy')} ${escapeHtml(t('stPowerOk'))}</li>`}</ul>
    `);
  }

export function renderCompositor(data: StabilitySnapshot): string {
    const compositor = data?.compositor;
    const warnings = (compositor?.recentWarnings ?? []).slice(0, 5).map(warning =>
      `<li>${escapeHtml(warning.message)}</li>`).join('');
    return section(t('stCompositorTitle'), `
      <p>Wayland: ${compositor?.wayland ? 'yes' : 'no'} · KWIN_LOG: ${compositor?.kwinLogEnabled ? 'on' : 'off'} · Health: ${escapeHtml(compositor?.compositorHealth ?? 'unknown')}</p>
      <p>Lag warnings: ${compositor?.lagCount ?? 0} · Dropped frames: ${compositor?.dropCount ?? 0}</p>
      <p class="monitor-hint">${escapeHtml(compositor?.compositorNote ?? '')}</p>
      ${warnings ? `<ul>${warnings}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(compositor?.inputLatencyNote ?? '')}</p>
    `);
  }

export function renderStabilityHtml(data: StabilitySnapshot): string {

    return `
      <div class="adv-toolbar"><button type="button" class="action-btn" data-st-refresh>${escapeHtml(t('stRefresh'))}</button></div>
      ${renderAlerts(data)}
      ${renderWatchdog(data)}
      ${renderPanic(data)}
      ${renderOom(data)}
      ${renderHung(data)}
      ${renderScheduler(data)}
      ${renderPriorities(data)}
      ${renderCstates(data)}
      ${renderPower(data)}
      ${renderCompositor(data)}
    `;
  
}
