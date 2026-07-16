// Memory/Boot/Storage intelligence dashboard (zram, PSI, boot diff, I/O schedulers).
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-intel-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

export class IntelligenceView {
  constructor({ getSystemIntelligence, getBootPlotSvg, onApplyFix, notify }) {
    this.getSystemIntelligence = getSystemIntelligence;
    this.getBootPlotSvg = getBootPlotSvg;
    this.onApplyFix = onApplyFix;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.bootPlot = null;
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('intelligence-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const refresh = e.target.closest('[data-intel-refresh]');
      if (refresh) {
        this.refresh().catch(err => logWarn('Intelligence refresh failed:', err));
        return;
      }
      const btn = e.target.closest('[data-intel-action]');
      if (!btn || this.busy) return;
      this.handleAction(btn);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.bootPlot = null;
    this.busy = false;
  }

  async handleAction(btn) {
    const type = btn.dataset.intelAction;
    if (!type || !this.onApplyFix) return;
    const params = {};
    if (type === 'applyIoScheduler') {
      params.device = btn.dataset.device;
      params.scheduler = btn.dataset.scheduler;
    } else if (type === 'maskService') {
      params.name = btn.dataset.service;
    } else if (type === 'enableTimer') {
      params.name = btn.dataset.timer;
    } else if (type === 'setEpp') {
      params.value = btn.dataset.epp;
    } else if (type === 'applyNetworkSysctl') {
      const entries = (this.data?.network?.sysctlRecommendations ?? [])
        .map(row => ({ key: row.key, value: String(row.value) }));
      if (entries.length === 0) return;
      params.entries = entries;
    }
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      const result = await this.onApplyFix({ type, params });
      if (result?.success) {
        this.notify?.(t('intelActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.notify?.(result?.error || t('intelActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Intelligence action failed:', error);
      this.notify?.(t('intelActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('intelSampling'), { skeleton: true });
    try {
      const [data, plot] = await Promise.all([
        this.getSystemIntelligence(),
        this.getBootPlotSvg?.().catch(() => null),
      ]);
      this.data = data;
      this.bootPlot = plot;
    } catch (e) {
      logWarn('Intelligence fetch failed:', e);
      this.root.innerHTML = `${loadingState(t('intelFailed'), { error: true })}
        <button type="button" class="action-btn" data-intel-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  renderMemory(memory) {
    const zram = memory?.zramSummary;
    const pressure = memory?.pressure;
    const rows = (memory?.zramDevices ?? []).map(dev => `
      <div class="service-item" role="listitem">
        <div class="item-info">
          <span class="item-name">${escapeHtml(dev.name)} <span class="item-description">${escapeHtml(dev.algorithm ?? '')}</span></span>
          <span class="item-description">
            ${escapeHtml(t('intelCompRatio'))}: ${dev.compRatio?.toFixed(2) ?? '—'}
            · ${escapeHtml(t('intelSaved'))}: ${formatBytes(dev.memorySavedBytes)}
            · ${escapeHtml(t('intelData'))}: ${formatBytes(dev.dataBytes)}
          </span>
        </div>
      </div>`).join('');

    const algoHints = (memory?.algorithmHints ?? [])
      .filter(hint => hint?.suggested)
      .map(hint => `<li>${escapeHtml(hint.device)}: ${escapeHtml(hint.current)} → ${escapeHtml(hint.suggested)} — ${escapeHtml(hint.reason)}</li>`)
      .join('');

    const psiLine = pressure?.level
      ? `${escapeHtml(t('intelPsi'))}: ${escapeHtml(pressure.level)} (some ${pressure.some10?.toFixed?.(1) ?? '—'}, full ${pressure.full10?.toFixed?.(1) ?? '—'})`
      : '';
    const psiSuggestions = (pressure?.suggestions ?? [])
      .map(s => `<li>${escapeHtml(s)}</li>`).join('');
    const conflict = memory?.zswap?.conflict
      ? `<p class="monitor-hint">${escapeHtml(t('intelZswapConflict'))}</p>
         ${actionButton(t('intelDisableZswap'), 'disableZswap')}`
      : '';
    const vm = memory?.vm;
    const vmLine = vm
      ? `swappiness=${vm.swappiness ?? '—'}, page-cluster=${vm.pageCluster ?? '—'}`
      : '';
    const vmTuneBtn = vm?.zramTuning?.issues?.length
      ? actionButton(t('intelApplyZramVm'), 'applyZramVmTuning')
      : '';

    return section(t('intelMemoryTitle'), `
      ${conflict}
      <p class="monitor-hint">${escapeHtml(psiLine)}</p>
      ${psiSuggestions ? `<ul>${psiSuggestions}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(t('intelZramTotals'))}: ${zram?.avgCompRatio?.toFixed?.(2) ?? '—'} ratio, ${formatBytes(zram?.totalSavedBytes)} ${escapeHtml(t('intelSaved'))}</p>
      <p class="monitor-hint">VM: ${escapeHtml(vmLine)} ${vmTuneBtn}</p>
      ${algoHints ? `<p class="monitor-hint">${escapeHtml(t('intelAlgoHints'))}</p><ul>${algoHints}</ul>` : ''}
      <div class="services-list" role="list">${rows || `<p>${escapeHtml(t('intelNoZram'))}</p>`}</div>`);
  }

  renderBootPlot() {
    const svg = this.bootPlot?.svg;
    if (!svg || !svg.includes('<svg')) return '';
    const encoded = encodeURIComponent(svg.replace(/[\n\r]/g, ' '));
    return `<div class="intel-boot-plot" role="img" aria-label="${escapeHtml(t('intelBootPlot'))}">
      <img src="data:image/svg+xml,${encoded}" alt="${escapeHtml(t('intelBootPlot'))}" loading="lazy" />
    </div>`;
  }

  renderBoot(boot) {
    if (!boot?.available) {
      return section(t('intelBootTitle'), `<p class="monitor-hint">${escapeHtml(boot?.reason ?? t('intelUnavailable'))}</p>`);
    }
    const timing = boot.snapshot?.timing;
    const diff = boot.diff;
    const regressions = (diff?.regressions ?? []).slice(0, 5).map(row =>
      `<li>${escapeHtml(row.unit)} +${row.deltaSec?.toFixed?.(1) ?? '—'}s</li>`
    ).join('');
    const opts = (boot.optimizations ?? []).slice(0, 4).map(opt => {
      let btn = '';
      if (opt.action === 'mask' && opt.unit?.endsWith('.service')) {
        const name = opt.unit.replace(/\.service$/, '');
        btn = actionButton(t('intelMaskService'), 'maskService', `data-service="${escapeHtml(name)}"`);
      }
      return `<div class="service-item"><div class="item-info">
        <span class="item-name">${escapeHtml(opt.unit)}</span>
        <span class="item-description">${escapeHtml(opt.reason)} (~${Math.round(opt.estimatedSavingSec)}s)</span>
        ${btn}
      </div></div>`;
    }).join('');
    const initrd = boot.initrd;
    return section(t('intelBootTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelBootTotal'))}: ${timing?.totalSec?.toFixed?.(1) ?? '—'}s · userspace ${timing?.userspaceSec?.toFixed?.(1) ?? '—'}s</p>
      ${diff?.totalDeltaSec ? `<p class="monitor-hint">${escapeHtml(t('intelBootDelta'))}: ${diff.totalDeltaSec.toFixed(1)}s</p>` : ''}
      ${regressions ? `<ul>${regressions}</ul>` : ''}
      ${initrd?.sizeMb ? `<p class="monitor-hint">initrd: ${initrd.sizeMb.toFixed(1)} MB${initrd.moduleCount != null ? ` · ${initrd.moduleCount} modules` : ''}${initrd.hint ? ` — ${escapeHtml(initrd.hint)}` : ''}</p>` : ''}
      ${this.renderBootPlot()}
      <div class="services-list">${opts}</div>`);
  }

  renderThermalSparkline(sparkline) {
    const points = sparkline?.points ?? [];
    if (points.length === 0) return '';
    const bars = points.map(point => {
      const height = Math.max(4, Math.round((point.norm ?? 0) * 100));
      const hot = point.throttling ? ' intel-spark-bar--hot' : '';
      return `<span class="intel-spark-bar${hot}" style="height:${height}%" title="${point.tempC?.toFixed?.(1) ?? '—'}°C"></span>`;
    }).join('');
    return `<div class="intel-thermal-spark" role="img" aria-label="${escapeHtml(t('intelThermalHistory'))}">
      <div class="intel-spark-track">${bars}</div>
      <span class="monitor-hint">${sparkline.min?.toFixed?.(0) ?? '—'}°C – ${sparkline.max?.toFixed?.(0) ?? '—'}°C</span>
    </div>`;
  }

  renderCpuThermal(cpuThermal) {
    if (!cpuThermal) {
      return section(t('intelCpuTitle'), `<p class="monitor-hint">${escapeHtml(t('intelUnavailable'))}</p>`);
    }
    const gov = cpuThermal.governor;
    const epp = cpuThermal.epp;
    const throttleLine = cpuThermal.throttle?.throttling
      ? `<p class="monitor-hint">${escapeHtml(t('intelThrottling'))}: ${escapeHtml(cpuThermal.throttle.detail ?? cpuThermal.throttle.reason ?? '')}</p>`
      : '';
    const govBtn = gov && !gov.matches
      ? actionButton(t('intelApplyGovernor'), 'applyContextGovernor')
      : '';
    const eppPresets = (epp?.presets ?? []).map(preset =>
      actionButton(preset.label, 'setEpp', `data-epp="${escapeHtml(preset.value)}"`)
    ).join(' ');
    const headroom = cpuThermal.headroom;
    const events = (cpuThermal.correlations?.events ?? []).slice(-3).map(event =>
      `<li>${new Date(event.at).toLocaleTimeString()} — ${event.cpuPercent?.toFixed?.(0) ?? '—'}% CPU @ ${event.tempC?.toFixed?.(1) ?? '—'}°C</li>`
    ).join('');

    return section(t('intelCpuTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelTemp'))}: ${cpuThermal.tempC?.toFixed?.(1) ?? '—'}°C · ${escapeHtml(t('intelHeadroom'))}: ${headroom?.headroomC?.toFixed?.(1) ?? '—'}°C (${escapeHtml(headroom?.level ?? 'unknown')})</p>
      <p class="monitor-hint">${escapeHtml(t('intelGovernor'))}: ${escapeHtml(gov?.current ?? '—')} → ${escapeHtml(gov?.recommended ?? '—')} ${govBtn}</p>
      <p class="monitor-hint">${escapeHtml(gov?.reason ?? '')}</p>
      ${throttleLine}
      ${this.renderThermalSparkline(cpuThermal.sparkline)}
      ${events ? `<p class="monitor-hint">${escapeHtml(t('intelThrottleEvents'))}</p><ul>${events}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(t('intelEpp'))}: ${escapeHtml(epp?.current ?? '—')} (${escapeHtml(t('intelEppRecommended'))}: ${escapeHtml(epp?.recommended ?? '—')})</p>
      <div class="monitor-controls">${eppPresets}</div>`);
  }

  renderNetwork(network) {
    if (!network) {
      return section(t('intelNetworkTitle'), `<p class="monitor-hint">${escapeHtml(t('intelUnavailable'))}</p>`);
    }
    const dns = network.dns;
    const dnsRows = (dns?.ranked ?? []).map(row =>
      `<li>${escapeHtml(row.label)}: ${row.ok ? `${row.latencyMs?.toFixed?.(0) ?? '—'}ms` : escapeHtml(t('intelDnsFailed'))}</li>`
    ).join('');
    const bottleneck = (network.bottleneck?.hints ?? []).map(h => `<li>${escapeHtml(h)}</li>`).join('');
    const sysctlRows = (network.sysctlRecommendations ?? []).slice(0, 5).map(row =>
      `<li>${escapeHtml(row.key)}: ${escapeHtml(String(row.current ?? 'unset'))} → ${escapeHtml(String(row.value))}</li>`
    ).join('');
    const sysctlBtn = (network.sysctlRecommendations ?? []).length
      ? actionButton(t('intelApplyNetworkSysctl'), 'applyNetworkSysctl')
      : '';
    const wifi = network.wifi;
    const wifiLine = wifi
      ? `${escapeHtml(wifi.iface ?? 'wlan')}: ${wifi.signalDbm ?? '—'} dBm${wifi.txBitrate ? ` · ${escapeHtml(wifi.txBitrate)}` : ''}`
      : escapeHtml(t('intelNoWifi'));
    const throughput = network.throughput?.observed?.mbps
      ?? network.throughput?.iperfLoopback?.mbps;

    return section(t('intelNetworkTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelGateway'))}: ${escapeHtml(network.gateway ?? '—')}${network.gatewayRttMs != null ? ` · ${network.gatewayRttMs.toFixed(1)}ms RTT` : ''}</p>
      <p class="monitor-hint">${escapeHtml(t('intelWifi'))}: ${wifiLine}</p>
      <p class="monitor-hint">${escapeHtml(t('intelThroughput'))}: ${throughput != null ? `${throughput.toFixed(1)} Mb/s` : '—'}</p>
      ${dnsRows ? `<p class="monitor-hint">${escapeHtml(t('intelDns'))}</p><ul>${dnsRows}</ul>` : ''}
      ${bottleneck ? `<p class="monitor-hint">${escapeHtml(t('intelBottleneck'))}</p><ul>${bottleneck}</ul>` : ''}
      ${sysctlRows ? `<p class="monitor-hint">${escapeHtml(t('intelSysctlRecs'))}</p><ul>${sysctlRows}</ul>${sysctlBtn}` : ''}
      ${network.sysctlDropIn?.filename ? `<p class="monitor-hint">${escapeHtml(t('intelSysctlDropIn'))}: ${escapeHtml(network.sysctlDropIn.filename)}</p>` : ''}`);
  }

  renderStorage(storage) {
    const devices = (storage?.devices ?? []).map(dev => {
      const applyBtn = dev.needsChange && dev.recommendation?.suggested
        ? actionButton(
          t('intelApplyScheduler'),
          'applyIoScheduler',
          `data-device="${escapeHtml(dev.name)}" data-scheduler="${escapeHtml(dev.recommendation.suggested)}"`
        )
        : '';
      return `
      <div class="service-item">
        <div class="item-info">
          <span class="item-name">${escapeHtml(dev.name)} <span class="item-description">${escapeHtml(dev.deviceClass)}</span></span>
          <span class="item-description">
            ${escapeHtml(t('intelScheduler'))}: ${escapeHtml(dev.scheduler ?? '—')}
            ${dev.needsChange ? ` → ${escapeHtml(dev.recommendation?.suggested ?? '')}` : ''}
          </span>
          ${dev.needsChange ? `<span class="item-description">${escapeHtml(dev.recommendation?.reason ?? '')}</span>` : ''}
          ${applyBtn}
        </div>
      </div>`;
    }).join('');

    const fstrim = storage?.fstrim;
    const fstrimLine = fstrim
      ? `${escapeHtml(t('intelFstrim'))}: ${fstrim.healthy ? t('intelActive') : t('intelInactive')}`
      : '';
    const fstrimBtn = fstrim && !fstrim.healthy
      ? actionButton(t('intelEnableFstrim'), 'enableTimer', 'data-timer="fstrim"')
      : '';
    const io = (storage?.ioLatency ?? []).slice(0, 5).map(sample =>
      `<li>${escapeHtml(sample.device)}: util ${sample.utilPercent?.toFixed?.(1) ?? '—'}%, read ${sample.avgReadLatencyMs?.toFixed?.(2) ?? '—'}ms, write ${sample.avgWriteLatencyMs?.toFixed?.(2) ?? '—'}ms, q ${sample.avgQueueLatencyMs?.toFixed?.(2) ?? '—'}ms</li>`
    ).join('');
    const frag = storage?.fragmentation;
    const fragLine = frag?.path
      ? `${escapeHtml(t('intelFragmentation'))}: ${frag.extentCount ?? '—'} extents, ${frag.fragmentedPercent?.toFixed?.(1) ?? '—'}% fragmented (${escapeHtml(frag.path)})`
      : '';

    return section(t('intelStorageTitle'), `
      <p class="monitor-hint">${fstrimLine} ${fstrimBtn}</p>
      ${fragLine ? `<p class="monitor-hint">${fragLine}</p>` : ''}
      ${io ? `<p class="monitor-hint">${escapeHtml(t('intelIoLatency'))}</p><ul>${io}</ul>` : ''}
      <div class="services-list">${devices}</div>`);
  }

  render() {
    if (!this.root || !this.data) return;
    const { memory, boot, storage, cpuThermal, network } = this.data;
    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-intel-refresh>${escapeHtml(t('intelRefresh'))}</button>
      </div>
      ${this.renderCpuThermal(cpuThermal)}
      ${this.renderMemory(memory)}
      ${this.renderNetwork(network)}
      ${this.renderBoot(boot)}
      ${this.renderStorage(storage)}`;
    this.root.setAttribute('aria-busy', 'false');
  }
}