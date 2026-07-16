// Advanced kernel/I/O/network tuning: THP, NUMA, realtime sched, modules, TCP, RPS.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function severityBadge(level) {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}" aria-label="${escapeHtml(meta.label)}">${escapeHtml(meta.prefix)}</span>`;
}

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-adv-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

export class AdvancedView {
  constructor({
    getAdvancedTuningSnapshot,
    applyThpPolicy,
    applyTcpCongestion,
    applyRealtimeSched,
    applyBlockReadahead,
    applyIntelligenceFix,
    setWorkload,
    notify,
  }) {
    this.getAdvancedTuningSnapshot = getAdvancedTuningSnapshot;
    this.applyThpPolicy = applyThpPolicy;
    this.applyTcpCongestion = applyTcpCongestion;
    this.applyRealtimeSched = applyRealtimeSched;
    this.applyBlockReadahead = applyBlockReadahead;
    this.applyIntelligenceFix = applyIntelligenceFix;
    this.setWorkload = setWorkload;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.workload = 'desktop';
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('advanced-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const refresh = e.target.closest('[data-adv-refresh]');
      if (refresh) {
        this.refresh().catch(err => logWarn('Advanced refresh failed:', err));
        return;
      }
      const workloadBtn = e.target.closest('[data-adv-workload]');
      if (workloadBtn) {
        const wl = workloadBtn.dataset.advWorkload;
        this.setWorkload(wl)
          .then(() => {
            this.workload = wl;
            return this.refresh();
          })
          .catch(err => logWarn('Workload change failed:', err));
        return;
      }
      const btn = e.target.closest('[data-adv-action]');
      if (!btn || this.busy) return;
      this.handleAction(btn);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.busy = false;
  }

  async handleAction(btn) {
    const type = btn.dataset.advAction;
    if (!type) return;
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      let result;
      if (type === 'applyThp') {
        result = await this.applyThpPolicy(btn.dataset.policy);
      } else if (type === 'applyTcp') {
        result = await this.applyTcpCongestion(btn.dataset.algorithm);
      } else if (type === 'applyRealtime') {
        result = await this.applyRealtimeSched(
          Number.parseInt(btn.dataset.pid, 10),
          Number.parseInt(btn.dataset.priority ?? '80', 10)
        );
      } else if (type === 'applyIoScheduler') {
        result = await this.applyIntelligenceFix({
          type: 'applyIoScheduler',
          params: { device: btn.dataset.device, scheduler: btn.dataset.scheduler },
        });
      } else if (type === 'applyReadahead') {
        result = await this.applyBlockReadahead(btn.dataset.device, Number(btn.dataset.kb));
      } else {
        return;
      }
      if (result?.success) {
        this.notify?.(t('advActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.notify?.(result?.error || t('advActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Advanced action failed:', error);
      this.notify?.(t('advActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('advSampling'));
    try {
      this.data = await this.getAdvancedTuningSnapshot(this.workload);
      this.workload = this.data?.workload ?? this.workload;
      this.render();
    } catch (error) {
      logWarn('Advanced snapshot failed:', error);
      this.root.innerHTML = `<p class="error-msg">${escapeHtml(t('advFailed'))}</p>
        <button type="button" class="action-btn" data-adv-refresh>${escapeHtml(t('retry'))}</button>`;
    } finally {
      this.root.removeAttribute('aria-busy');
    }
  }

  renderWorkloadPicker() {
    const options = ['desktop', 'audio', 'realtime', 'database', 'vm', 'server'];
    const buttons = options.map(wl => {
      const active = wl === this.workload ? 'aria-pressed="true"' : '';
      return `<button type="button" class="action-btn" data-adv-workload="${wl}" ${active}>${escapeHtml(t(`advWorkload_${wl}`))}</button>`;
    }).join(' ');
    return section(t('advWorkloadTitle'), `<p class="monitor-hint">${escapeHtml(t('advWorkloadHint'))}</p><div class="adv-workload-row">${buttons}</div>`);
  }

  renderThp(thp) {
    if (!thp?.state) return '';
    const rec = thp.recommended ?? {};
    const mismatch = thp.state.policy !== rec.policy;
    const level = mismatch ? 'warning' : 'healthy';
    return section(t('advThpTitle'), `
      <p>${severityBadge(level)} ${escapeHtml(t('advThpCurrent'))}: <code>${escapeHtml(thp.state.policy)}</code>
        · defrag <code>${escapeHtml(thp.state.defragPolicy ?? '—')}</code></p>
      <p>${escapeHtml(t('advThpRecommended'))}: <code>${escapeHtml(rec.policy ?? '—')}</code> — ${escapeHtml(rec.reason ?? '')}</p>
      <p class="monitor-hint">khugepaged scan ${escapeHtml(String(thp.state.khugepagedScan ?? '—'))}ms · sleep ${escapeHtml(String(thp.state.khugepagedSleep ?? '—'))}</p>
      ${rec.policy ? actionButton(t('advApplyThp', { policy: rec.policy }), 'applyThp', `data-policy="${escapeHtml(rec.policy)}"`) : ''}
    `);
  }

  renderRealtime(realtime) {
    const rows = (realtime?.processes ?? []);
    if (!rows.length) {
      return section(t('advRealtimeTitle'), `<p class="monitor-hint">${escapeHtml(t('advRealtimeNone'))}</p>`);
    }
    const list = rows.map(proc => {
      const level = proc.policyName === 'SCHED_FIFO' ? 'healthy' : 'warning';
      const rec = proc.recommendation;
      const apply = rec?.command
        ? actionButton(t('advApplyFifo'), 'applyRealtime', `data-pid="${proc.pid}" data-priority="${rec.priority ?? 80}"`)
        : '';
      return `<li>${severityBadge(level)} <code>${escapeHtml(proc.comm)}</code> (pid ${proc.pid})
        · ${escapeHtml(proc.policyName)} ${apply}</li>`;
    }).join('');
    return section(t('advRealtimeTitle'), `<ul class="adv-list">${list}</ul>`);
  }

  renderNuma(numa) {
    if (!numa?.relevant) {
      return section(t('advNumaTitle'), `<p class="monitor-hint">${escapeHtml(t('advNumaHidden'))}</p>`);
    }
    const nodes = (numa.nodes ?? []).map(n => `<li>${escapeHtml(n.line ?? '')}${n.sizeLine ? ` · ${escapeHtml(n.sizeLine)}` : ''}</li>`).join('');
    return section(t('advNumaTitle'), `<ul class="adv-list">${nodes}</ul>`);
  }

  renderModules(modules) {
    const suggestions = modules?.suggestions ?? [];
    if (!suggestions.length) {
      return section(t('advModulesTitle'), `<p class="monitor-hint">${escapeHtml(t('advModulesOk'))}</p>`);
    }
    const list = suggestions.map(s => `<li>${severityBadge('suggestion')} <code>${escapeHtml(s.module)}</code>
      — ${escapeHtml(s.reason)}<br><code>${escapeHtml(s.grubParam)}</code></li>`).join('');
    return section(t('advModulesTitle'), `<ul class="adv-list">${list}</ul>`);
  }

  renderBlockIo(blockIo) {
    const devices = blockIo?.devices ?? [];
    if (!devices.length) return '';
    const rows = devices.map(dev => {
      const rec = dev.recommendation;
      const apply = rec?.scheduler
        ? actionButton(t('advApplyScheduler', { sched: rec.scheduler }), 'applyIoScheduler',
          `data-device="${escapeHtml(dev.name)}" data-scheduler="${escapeHtml(rec.scheduler)}"`)
        : '';
      return `<li><code>${escapeHtml(dev.name)}</code> (${escapeHtml(dev.class)}) scheduler <code>${escapeHtml(dev.scheduler ?? '—')}</code>
        · nr_requests ${dev.nrRequests ?? '—'} · io_poll ${dev.ioPoll ? 'on' : 'off'}
        ${rec ? `<br>${escapeHtml(rec.reason)} ${apply}` : ''}
        <br>read-ahead <code>${dev.readAheadKb ?? '—'} KiB</code> → ${dev.readaheadRecommendation?.kb ?? '—'} KiB
        ${actionButton('Apply read-ahead', 'applyReadahead', `data-device="${escapeHtml(dev.name)}" data-kb="${dev.readaheadRecommendation?.kb ?? ''}"`)}</li>`;
    }).join('');
    return section(t('advIoTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderTcp(tcp) {
    if (!tcp) return '';
    const ranked = (tcp.ranked ?? []).map((row, idx) => {
      const level = row.algorithm === tcp.recommended ? 'healthy' : idx === 0 ? 'suggestion' : 'info';
      const active = row.note === 'active' ? ` ${severityBadge('healthy')}` : '';
      const apply = row.algorithm !== tcp.current
        ? actionButton(t('advApplyTcp', { algo: row.algorithm }), 'applyTcp', `data-algorithm="${escapeHtml(row.algorithm)}"`)
        : '';
      return `<li>${severityBadge(level)} <code>${escapeHtml(row.algorithm)}</code>
        RTT ${row.rttMs?.toFixed?.(1) ?? '—'}ms · ~${row.throughputMbps ?? '—'} Mbps${active} ${apply}</li>`;
    }).join('');
    return section(t('advTcpTitle'), `
      <p>${escapeHtml(t('advTcpCurrent'))}: <code>${escapeHtml(tcp.current ?? '—')}</code></p>
      <p class="monitor-hint">${escapeHtml(tcp.note ?? '')}</p>
      <ul class="adv-list">${ranked}</ul>
    `);
  }

  renderRps(rps) {
    const ifaces = rps?.interfaces ?? [];
    if (!ifaces.length) return '';
    const rows = ifaces.map(iface => {
      const rec = iface.recommendation;
      return `<li><code>${escapeHtml(iface.iface)}</code> — ${escapeHtml(rec?.note ?? '')}
        <br><code>rps_cpus example: ${escapeHtml(rec?.exampleMask ?? '—')}</code></li>`;
    }).join('');
    return section(t('advRpsTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderTiered(tiered) {
    const hints = tiered?.hints ?? [];
    if (!hints.length) return '';
    const rows = hints.map(h => `<li>${severityBadge('info')} <strong>${escapeHtml(h.tech)}</strong> — ${escapeHtml(h.note)}</li>`).join('');
    return section(t('advTieredTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderKernelHz(hz) {
    if (!hz) return '';
    const level = hz.recommendation === 'desktop' ? 'healthy' : 'info';
    return section(t('advHzTitle'), `
      <p>${severityBadge(level)} CONFIG_HZ ≈ <code>${hz.hz ?? 'unknown'}</code>
        · nohz_full ${hz.nohzFull ? 'enabled' : 'disabled'}</p>
      <p class="monitor-hint">${escapeHtml(t('advHzHint'))}</p>
    `);
  }

  renderCpuCores(cpuCores, autogroup) {
    const rows = (cpuCores?.cores ?? []).map(core => `<li>CPU ${core.cpu}: <code>${core.currentMhz?.toFixed?.(0) ?? '—'} MHz</code> / ${core.maxMhz?.toFixed?.(0) ?? '—'} MHz</li>`).join('');
    return section('Per-core frequency & autogroup', `<ul class="adv-list">${rows || '<li>cpufreq unavailable</li>'}</ul><p class="monitor-hint">${escapeHtml(autogroup?.explanation ?? '')}</p>`);
  }

  renderIrq(irq) {
    const groups = Object.entries(irq?.groups ?? {}).filter(([, rows]) => rows?.length);
    if (!groups.length) return '';
    return section('IRQ affinity', `<p class="monitor-hint">${irq.cpus ?? 0} CPUs visible. Never assign an IRQ an empty CPU mask.</p><ul class="adv-list">${groups.map(([kind, rows]) => `<li><code>${escapeHtml(kind)}</code>: ${rows.length} IRQs</li>`).join('')}</ul>`);
  }

  render() {
    if (!this.root || !this.data) return;
    const d = this.data;
    this.root.innerHTML = `
      <div class="adv-toolbar">
        <button type="button" class="action-btn" data-adv-refresh>${escapeHtml(t('advRefresh'))}</button>
      </div>
      ${this.renderWorkloadPicker()}
      ${this.renderRealtime(d.realtime)}
      ${this.renderThp(d.thp)}
      ${this.renderNuma(d.numa)}
      ${this.renderModules(d.modules)}
      ${this.renderBlockIo(d.blockIo)}
      ${this.renderTcp(d.tcp)}
      ${this.renderRps(d.rps)}
      ${this.renderTiered(d.tiered)}
      ${this.renderKernelHz(d.kernelHz)}
      ${this.renderCpuCores(d.cpuCores, d.autogroup)}
      ${this.renderIrq(d.irq)}
    `;
  }
}
