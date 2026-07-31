// Memory + boot + thermal HTML builders for intelligence dashboard.
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  actionButton,
  formatBytes,
  parseIntelligenceAction,
} from './gui-intelligence-parse.js';
import type {
  BootPlotView,
  BootView,
  CpuThermalView,
  MemoryView,
  SystemIntelligenceView,
} from './gui-intelligence-parse.js';

export function renderMemory(memory: MemoryView | null): string {
  const rowsHtml = (memory?.zramDevices ?? []).map(device => `
      <div class="service-item" role="listitem"><div class="item-info">
        <span class="item-name">${escapeHtml(device.name)} <span class="item-description">${escapeHtml(device.algorithm)}</span></span>
        <span class="item-description">${escapeHtml(t('intelCompRatio'))}: ${device.compRatio?.toFixed(2) ?? '—'}
          · ${escapeHtml(t('intelSaved'))}: ${formatBytes(device.memorySavedBytes)}
          · ${escapeHtml(t('intelData'))}: ${formatBytes(device.dataBytes)}</span>
      </div></div>`).join('');
  const hints = (memory?.algorithmHints ?? []).map(hint =>
    `<li>${escapeHtml(hint.device)}: ${escapeHtml(hint.current)} → ${escapeHtml(hint.suggested)} — ${escapeHtml(hint.reason)}</li>`).join('');
  const pressure = memory?.pressure;
  const psiLine = pressure?.level
    ? `${escapeHtml(t('intelPsi'))}: ${escapeHtml(pressure.level)} (some ${pressure.some10?.toFixed(1) ?? '—'}, full ${pressure.full10?.toFixed(1) ?? '—'})`
    : '';
  const suggestions = (pressure?.suggestions ?? []).map(suggestion => `<li>${escapeHtml(suggestion)}</li>`).join('');
  const conflict = memory?.zswapConflict
    ? `<p class="monitor-hint">${escapeHtml(t('intelZswapConflict'))}</p>${actionButton(t('intelDisableZswap'), 'disableZswap')}`
    : '';
  const vm = memory?.vm;
  const vmLine = vm ? `swappiness=${vm.swappiness ?? '—'}, page-cluster=${vm.pageCluster ?? '—'}` : '';
  const tune = vm?.needsTuning ? actionButton(t('intelApplyZramVm'), 'applyZramVmTuning') : '';
  return section(t('intelMemoryTitle'), `
      ${conflict}<p class="monitor-hint">${escapeHtml(psiLine)}</p>${suggestions ? `<ul>${suggestions}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(t('intelZramTotals'))}: ${memory?.zramSummary.avgCompRatio?.toFixed(2) ?? '—'} ratio, ${formatBytes(memory?.zramSummary.totalSavedBytes)} ${escapeHtml(t('intelSaved'))}</p>
      <p class="monitor-hint">VM: ${escapeHtml(vmLine)} ${tune}</p>
      ${hints ? `<p class="monitor-hint">${escapeHtml(t('intelAlgoHints'))}</p><ul>${hints}</ul>` : ''}
      <div class="services-list" role="list">${rowsHtml || `<p>${escapeHtml(t('intelNoZram'))}</p>`}</div>`);
}

export function renderBootPlot(bootPlot: BootPlotView | null): string {
  if (!bootPlot) return '';
  const encoded = encodeURIComponent(bootPlot.svg.replace(/[\n\r]/g, ' '));
  return `<div class="intel-boot-plot" role="img" aria-label="${escapeHtml(t('intelBootPlot'))}">
      <img src="data:image/svg+xml,${encoded}" alt="${escapeHtml(t('intelBootPlot'))}" loading="lazy" />
    </div>`;
}

export function renderBoot(
  data: SystemIntelligenceView,
  boot: BootView,
  bootPlot: BootPlotView | null,
): string {
  if (!boot.available) {
    return section(t('intelBootTitle'), `<p class="monitor-hint">${escapeHtml(boot.reason || t('intelUnavailable'))}</p>`);
  }
  const regressions = boot.regressions.slice(0, 5).map(row =>
    `<li>${escapeHtml(row.unit)} +${row.deltaSec?.toFixed(1) ?? '—'}s</li>`).join('');
  const optimizations = boot.optimizations.slice(0, 4).map((optimization) => {
    const service = optimization.unit.endsWith('.service') ? optimization.unit.replace(/\.service$/, '') : '';
    const fix = parseIntelligenceAction('maskService', { service }, data);
    const button = optimization.action === 'mask' && fix
      ? actionButton(t('intelMaskService'), 'maskService', `data-service="${escapeHtml(service)}"`)
      : '';
    return `<div class="service-item"><div class="item-info"><span class="item-name">${escapeHtml(optimization.unit)}</span>
        <span class="item-description">${escapeHtml(optimization.reason)} (~${Math.round(optimization.estimatedSavingSec)}s)</span>${button}</div></div>`;
  }).join('');
  const initrd = boot.initrd;
  return section(t('intelBootTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelBootTotal'))}: ${boot.timing.totalSec?.toFixed(1) ?? '—'}s · userspace ${boot.timing.userspaceSec?.toFixed(1) ?? '—'}s</p>
      ${boot.totalDeltaSec ? `<p class="monitor-hint">${escapeHtml(t('intelBootDelta'))}: ${boot.totalDeltaSec.toFixed(1)}s</p>` : ''}
      ${regressions ? `<ul>${regressions}</ul>` : ''}
      ${initrd?.sizeMb ? `<p class="monitor-hint">initrd: ${initrd.sizeMb.toFixed(1)} MB${initrd.moduleCount !== null ? ` · ${initrd.moduleCount} modules` : ''}${initrd.hint ? ` — ${escapeHtml(initrd.hint)}` : ''}</p>` : ''}
      ${renderBootPlot(bootPlot)}<div class="services-list">${optimizations}</div>`);
}

export function renderThermalSparkline(sparkline: CpuThermalView['sparkline']): string {
  if (!sparkline?.points.length) return '';
  const bars = sparkline.points.map((point) => {
    const height = Math.max(4, Math.round(point.norm * 100));
    return `<span class="intel-spark-bar${point.throttling ? ' intel-spark-bar--hot' : ''}" style="height:${height}%" title="${point.tempC?.toFixed(1) ?? '—'}°C"></span>`;
  }).join('');
  return `<div class="intel-thermal-spark" role="img" aria-label="${escapeHtml(t('intelThermalHistory'))}">
      <div class="intel-spark-track">${bars}</div><span class="monitor-hint">${sparkline.min?.toFixed(0) ?? '—'}°C – ${sparkline.max?.toFixed(0) ?? '—'}°C</span></div>`;
}

export function renderCpuThermal(data: SystemIntelligenceView, cpu: CpuThermalView | null): string {
  if (!cpu) return section(t('intelCpuTitle'), `<p class="monitor-hint">${escapeHtml(t('intelUnavailable'))}</p>`);
  const throttle = cpu.throttle.throttling
    ? `<p class="monitor-hint">${escapeHtml(t('intelThrottling'))}: ${escapeHtml(cpu.throttle.detail || cpu.throttle.reason)}</p>` : '';
  const governorButton = !cpu.governor.matches ? actionButton(t('intelApplyGovernor'), 'applyContextGovernor') : '';
  const presets = cpu.epp.presets.flatMap((preset) => {
    const fix = parseIntelligenceAction('setEpp', { epp: preset.value }, data);
    return fix ? [actionButton(preset.label, 'setEpp', `data-epp="${escapeHtml(preset.value)}"`)] : [];
  }).join(' ');
  const events = cpu.events.slice(-3).map(event =>
    `<li>${new Date(event.at).toLocaleTimeString()} — ${event.cpuPercent?.toFixed(0) ?? '—'}% CPU @ ${event.tempC?.toFixed(1) ?? '—'}°C</li>`).join('');
  return section(t('intelCpuTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelTemp'))}: ${cpu.tempC?.toFixed(1) ?? '—'}°C · ${escapeHtml(t('intelHeadroom'))}: ${cpu.headroom.headroomC?.toFixed(1) ?? '—'}°C (${escapeHtml(cpu.headroom.level)})</p>
      <p class="monitor-hint">${escapeHtml(t('intelGovernor'))}: ${escapeHtml(cpu.governor.current)} → ${escapeHtml(cpu.governor.recommended)} ${governorButton}</p>
      <p class="monitor-hint">${escapeHtml(cpu.governor.reason)}</p>${throttle}${renderThermalSparkline(cpu.sparkline)}
      ${events ? `<p class="monitor-hint">${escapeHtml(t('intelThrottleEvents'))}</p><ul>${events}</ul>` : ''}
      <p class="monitor-hint">${escapeHtml(t('intelEpp'))}: ${escapeHtml(cpu.epp.current)} (${escapeHtml(t('intelEppRecommended'))}: ${escapeHtml(cpu.epp.recommended)})</p>
      <div class="monitor-controls">${presets}</div>`);
}
