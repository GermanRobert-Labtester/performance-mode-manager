// Stability, responsiveness, and deep power: watchdog, OOM, scheduler, priorities, C-states.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function badge(level) {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

function btn(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-st-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

export class StabilityView {
  constructor({
    getDesktopStabilitySnapshot,
    applyWatchdogSysctl,
    applyPanicSysctl,
    applySchedulerPreset,
    applyProcessNice,
    applyProcessIonice,
    applyCpulimit,
    setSystemdWatchdog,
    authenticateFresh,
    notify,
  }) {
    this.getDesktopStabilitySnapshot = getDesktopStabilitySnapshot;
    this.applyWatchdogSysctl = applyWatchdogSysctl;
    this.applyPanicSysctl = applyPanicSysctl;
    this.applySchedulerPreset = applySchedulerPreset;
    this.applyProcessNice = applyProcessNice;
    this.applyProcessIonice = applyProcessIonice;
    this.applyCpulimit = applyCpulimit;
    this.setSystemdWatchdog = setSystemdWatchdog;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('stability-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(e) {
    if (e.target.closest('[data-st-refresh]')) {
      await this.refresh().catch(err => logWarn('Stability refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = e.target.closest('[data-st-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const action = el.dataset.stAction;
      let result;
      const auth = ['watchdog', 'panic', 'systemd-wdt', 'nice', 'ionice', 'cpulimit', 'scheduler-preset'].includes(action)
        ? await this.authenticateFresh()
        : { ok: true };
      if (!auth?.ok) { this.notify?.(t('stAuthFailed'), 'warning'); return; }

      if (action === 'watchdog') {
        result = await this.applyWatchdogSysctl(el.dataset.key, Number(el.dataset.value));
      } else if (action === 'panic') {
        result = await this.applyPanicSysctl(el.dataset.key, Number(el.dataset.value));
      } else if (action === 'scheduler-preset') {
        result = await this.applySchedulerPreset(el.dataset.preset);
      } else if (action === 'nice') {
        result = await this.applyProcessNice(Number(el.dataset.pid), Number(el.dataset.nice));
      } else if (action === 'ionice') {
        result = await this.applyProcessIonice(
          Number(el.dataset.pid), Number(el.dataset.class), Number(el.dataset.level)
        );
      } else if (action === 'cpulimit') {
        result = await this.applyCpulimit(Number(el.dataset.pid), Number(el.dataset.limit));
      } else if (action === 'systemd-wdt') {
        result = await this.setSystemdWatchdog('30s', '10min');
      }
      if (result?.success) {
        this.notify?.(t('stActionSuccess'), 'success');
        await this.refresh();
      } else if (result) {
        this.notify?.(result.error || t('stActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Stability action failed:', error);
      this.notify?.(t('stActionFailed'), 'error');
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('stSampling'));
    try {
      this.data = await this.getDesktopStabilitySnapshot();
      this.render();
    } catch (error) {
      this.root.innerHTML = `<p>${escapeHtml(t('stFailed'))}</p><button type="button" class="action-btn" data-st-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      this.root.removeAttribute('aria-busy');
    }
  }

  renderAlerts() {
    const alerts = this.data?.alerts ?? [];
    if (!alerts.length) return section(t('stAlertsTitle'), `<p>${badge('healthy')} ${escapeHtml(t('stNoAlerts'))}</p>`);
    return section(t('stAlertsTitle'), `<ul class="adv-list">${alerts.map(a => `<li>${badge('warning')} ${escapeHtml(a)}</li>`).join('')}</ul>`);
  }

  renderWatchdog() {
    const w = this.data?.watchdog;
    if (!w) return '';
    const rows = (w.values ?? []).map(v => {
      const rec = w.recommendations?.find(r => r.key === v.key);
      const mismatch = rec && v.current != null && v.current !== rec.recommended;
      const apply = mismatch
        ? btn(t('stApplyRecommended'), 'watchdog', `data-key="${v.key}" data-value="${rec.recommended}"`)
        : '';
      return `<li>${badge(mismatch ? 'warning' : 'healthy')} <code>${escapeHtml(v.key)}</code>=${v.current ?? '—'}
        ${rec ? `→ ${rec.recommended}` : ''} ${apply}</li>`;
    }).join('');
    const hw = w.hardware ?? {};
    return section(t('stWatchdogTitle'), `
      <p>${badge(hw.devWatchdog ? 'healthy' : 'info')} /dev/watchdog ${hw.devWatchdog ? 'present' : 'absent'}
        · sp5100_tco ${hw.sp5100Loaded ? 'loaded' : 'not loaded'}</p>
      <ul class="adv-list">${rows}</ul>
      <p class="monitor-hint">${escapeHtml(w.systemd?.recommended?.note ?? '')}</p>
      ${btn(t('stSystemdWatchdog'), 'systemd-wdt')}
    `);
  }

  renderPanic() {
    const p = this.data?.panicKdump;
    if (!p) return '';
    const panicRows = (p.panic ?? []).map(row =>
      `<li><code>${row.key}</code>=${row.current ?? '—'}</li>`).join('');
    const kdump = p.kdump ?? {};
    return section(t('stPanicTitle'), `
      <ul class="adv-list">${panicRows}</ul>
      <p>${badge(kdump.operational ? 'healthy' : 'warning')} kdump ${kdump.operational ? 'operational' : 'not ready'}</p>
      ${btn(t('stPanicOnOops'), 'panic', 'data-key="panic_on_oops" data-value="1"')}
    `);
  }

  renderOom() {
    const oom = this.data?.oom;
    if (!oom) return '';
    const events = (oom.events ?? []).slice(0, 8).map(e =>
      `<li>${escapeHtml(e.comm)} pid ${e.pid}</li>`).join('');
    const psi = oom.psi;
    return section(t('stOomTitle'), `
      <p>PSI: ${escapeHtml(psi?.level ?? 'unknown')}</p>
      <ul class="adv-list">${events || `<li>${escapeHtml(t('stOomNone'))}</li>`}</ul>
      ${oom.suggestion ? `<p class="monitor-hint">${escapeHtml(oom.suggestion)}</p>` : ''}
    `);
  }

  renderHung() {
    const h = this.data?.hung;
    const tasks = (h?.tasks ?? []).slice(0, 6).map(tk =>
      `<li>${badge('critical')} ${escapeHtml(tk.comm)} pid ${tk.pid} · ${tk.seconds}s</li>`).join('');
    return section(t('stHungTitle'), `
      <p>timeout=${h?.timeoutSecs ?? '—'}s</p>
      <ul class="adv-list">${tasks || `<li>${escapeHtml(t('stHungNone'))}</li>`}</ul>
      <p class="monitor-hint">${escapeHtml(h?.note ?? '')}</p>
    `);
  }

  renderScheduler() {
    const s = this.data?.scheduler;
    if (!s) return '';
    const tunables = (s.tunables ?? []).map(tu =>
      `<li><code>${tu.key}</code> ${tu.current ?? '—'} ns</li>`).join('');
    const presets = Object.keys(s.presets ?? {}).map(id =>
      btn(s.presets[id].label, 'scheduler-preset', `data-preset="${id}"`)).join(' ');
    return section(t('stSchedulerTitle'), `
      <p>${escapeHtml(t('stSchedulerEngine'))}: ${escapeHtml(s.scheduler ?? 'CFS')}</p>
      <ul class="adv-list">${tunables}</ul>
      <div class="adv-workload-row">${presets}</div>
    `);
  }

  renderPriorities() {
    const pr = this.data?.priorities;
    if (!pr) return '';
    const mismatches = (pr.audited ?? []).filter(r => r.mismatch).slice(0, 8);
    const rows = mismatches.map(r => {
      const rule = r.rule;
      const niceBtn = rule ? btn(t('stFixNice'), 'nice', `data-pid="${r.pid}" data-nice="${rule.nice}"`) : '';
      const ioBtn = rule ? btn(t('stFixIo'), 'ionice',
        `data-pid="${r.pid}" data-class="${rule.ioniceClass}" data-level="${rule.ioniceLevel}"`) : '';
      return `<li>${badge('warning')} ${escapeHtml(r.name)} nice=${r.nice} · ${rule?.label ?? '—'} ${niceBtn} ${ioBtn}</li>`;
    }).join('');
    const highCpu = (pr.highCpu ?? []).slice(0, 4).map(p =>
      `<li>${escapeHtml(p.name)} ${p.cpu?.toFixed?.(0) ?? 0}% CPU
        ${pr.cpulimitAvailable ? btn(t('stCap70'), 'cpulimit', `data-pid="${p.pid}" data-limit="70"`) : ''}</li>`
    ).join('');
    return section(t('stPriorityTitle'), `
      <ul class="adv-list">${rows || `<li>${escapeHtml(t('stPriorityOk'))}</li>`}</ul>
      ${highCpu ? `<p>${escapeHtml(t('stHighCpu'))}</p><ul class="adv-list">${highCpu}</ul>` : ''}
    `);
  }

  renderCstates() {
    const cs = this.data?.cstates;
    const states = (cs?.states ?? []).slice(0, 6).map(s =>
      `<li>${escapeHtml(s.name)} ${s.residencyPct?.toFixed?.(1) ?? '—'}%</li>`).join('');
    const issues = (cs?.analysis?.issues ?? []).map(i => `<li>${badge('warning')} ${escapeHtml(i)}</li>`).join('');
    return section(t('stCstateTitle'), `<ul class="adv-list">${states}</ul><ul class="adv-list">${issues}</ul>`);
  }

  renderPower() {
    const pw = this.data?.power;
    const conflicts = (pw?.conflicts ?? []).map(c =>
      `<li>${badge('critical')} ${escapeHtml(c.a)} + ${escapeHtml(c.b)}</li>`).join('');
    const active = (pw?.active ?? []).join(', ') || 'none';
    return section(t('stPowerConflictTitle'), `
      <p>${escapeHtml(t('stPowerActive'))}: ${escapeHtml(active)}</p>
      <ul class="adv-list">${conflicts || `<li>${badge('healthy')} ${escapeHtml(t('stPowerOk'))}</li>`}</ul>
    `);
  }

  renderCompositor() {
    const c = this.data?.compositor;
    const warnings = (c?.recentWarnings ?? []).slice(0, 5).map(w =>
      `<li>${escapeHtml(w.message ?? '')}</li>`).join('');
    return section(t('stCompositorTitle'), `
      <p>Wayland: ${c?.wayland ? 'yes' : 'no'} · KWIN_LOG: ${c?.kwinLogEnabled ? 'on' : 'off'} · Health: ${escapeHtml(c?.compositorHealth ?? 'unknown')}</p>
      <p>Lag warnings: ${c?.lagCount ?? 0} · Dropped frames: ${c?.dropCount ?? 0}</p>
      <p class="monitor-hint">${escapeHtml(c?.compositorNote ?? '')}</p>
      ${warnings ? `<ul>${warnings}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(c?.inputLatencyNote ?? '')}</p>
    `);
  }

  render() {
    if (!this.root || !this.data) return;
    this.root.innerHTML = `
      <div class="adv-toolbar"><button type="button" class="action-btn" data-st-refresh>${escapeHtml(t('stRefresh'))}</button></div>
      ${this.renderAlerts()}
      ${this.renderWatchdog()}
      ${this.renderPanic()}
      ${this.renderOom()}
      ${this.renderHung()}
      ${this.renderScheduler()}
      ${this.renderPriorities()}
      ${this.renderCstates()}
      ${this.renderPower()}
      ${this.renderCompositor()}
    `;
  }
}