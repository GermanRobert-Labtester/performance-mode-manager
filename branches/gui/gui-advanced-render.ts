import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  WORKLOADS,
  actionButton,
  isBlockDevice,
  severityBadge,
} from './gui-advanced-parse.js';
import type {
  AdvancedSnapshot, ModulesPanel, NumaPanel, RealtimePanel, Severity, TcpPanel, ThpPanel, Workload,
} from './gui-advanced-parse.js';


export function renderWorkloadPicker(workload: Workload): string {
    const buttons = WORKLOADS.map(workload => {
      const active = workload === workload ? 'aria-pressed="true"' : '';
      return `<button type="button" class="action-btn" data-adv-workload="${workload}" ${active}>${escapeHtml(t(`advWorkload_${workload}`))}</button>`;
    }).join(' ');
    return section(t('advWorkloadTitle'), `<p class="monitor-hint">${escapeHtml(t('advWorkloadHint'))}</p><div class="adv-workload-row">${buttons}</div>`);
  }

export function renderThp(panel: ThpPanel | null): string {
    if (!panel) return '';
    const mismatch = panel.recommended.policy !== null && panel.state.policy !== panel.recommended.policy;
    return section(t('advThpTitle'), `
      <p>${severityBadge(mismatch ? 'warning' : 'healthy')} ${escapeHtml(t('advThpCurrent'))}: <code>${escapeHtml(panel.state.policy)}</code>
        · defrag <code>${escapeHtml(panel.state.defragPolicy)}</code></p>
      <p>${escapeHtml(t('advThpRecommended'))}: <code>${escapeHtml(panel.recommended.policy ?? '—')}</code> — ${escapeHtml(panel.recommended.reason)}</p>
      <p class="monitor-hint">khugepaged scan ${escapeHtml(panel.state.khugepagedScan)}ms · sleep ${escapeHtml(panel.state.khugepagedSleep)}</p>
      ${panel.recommended.policy ? actionButton(t('advApplyThp', { policy: panel.recommended.policy }), 'applyThp', `data-policy="${panel.recommended.policy}"`) : ''}
    `);
  }

export function renderRealtime(panel: RealtimePanel): string {
    if (!panel.processes.length) return section(t('advRealtimeTitle'), `<p class="monitor-hint">${escapeHtml(t('advRealtimeNone'))}</p>`);
    const list = panel.processes.map(process => {
      const apply = process.canApply && process.priority !== null
        ? actionButton(t('advApplyFifo'), 'applyRealtime', `data-pid="${process.pid}" data-priority="${process.priority}"`)
        : '';
      return `<li>${severityBadge(process.policyName === 'SCHED_FIFO' ? 'healthy' : 'warning')} <code>${escapeHtml(process.comm)}</code> (pid ${process.pid})
        · ${escapeHtml(process.policyName)} ${apply}</li>`;
    }).join('');
    return section(t('advRealtimeTitle'), `<ul class="adv-list">${list}</ul>`);
  }

export function renderNuma(panel: NumaPanel): string {
    if (!panel.relevant) return section(t('advNumaTitle'), `<p class="monitor-hint">${escapeHtml(t('advNumaHidden'))}</p>`);
    const nodes = panel.nodes.map(node => `<li>${escapeHtml(node.line)}${node.sizeLine ? ` · ${escapeHtml(node.sizeLine)}` : ''}</li>`).join('');
    return section(t('advNumaTitle'), `<ul class="adv-list">${nodes}</ul>`);
  }

export function renderModules(panel: ModulesPanel): string {
    if (!panel.suggestions.length) return section(t('advModulesTitle'), `<p class="monitor-hint">${escapeHtml(t('advModulesOk'))}</p>`);
    const list = panel.suggestions.map(suggestion => `<li>${severityBadge('suggestion')} <code>${escapeHtml(suggestion.module)}</code>
      — ${escapeHtml(suggestion.reason)}<br><code>${escapeHtml(suggestion.grubParam)}</code></li>`).join('');
    return section(t('advModulesTitle'), `<ul class="adv-list">${list}</ul>`);
  }

export function renderBlockIo(panel: AdvancedSnapshot['blockIo']): string {
    if (!panel.devices.length) return '';
    const rows = panel.devices.map(device => {
      const recommendation = device.recommendation;
      const schedulerButton = recommendation?.scheduler && isBlockDevice(device.name)
        ? actionButton(t('advApplyScheduler', { sched: recommendation.scheduler }), 'applyIoScheduler',
          `data-device="${escapeHtml(device.name)}" data-scheduler="${escapeHtml(recommendation.scheduler)}"`)
        : '';
      const readaheadButton = device.readaheadRecommendation && isBlockDevice(device.name)
        ? actionButton('Apply read-ahead', 'applyReadahead',
          `data-device="${escapeHtml(device.name)}" data-kb="${device.readaheadRecommendation.kb}"`)
        : '';
      return `<li><code>${escapeHtml(device.name)}</code> (${escapeHtml(device.deviceClass)}) scheduler <code>${escapeHtml(device.scheduler)}</code>
        · nr_requests ${device.nrRequests ?? '—'} · io_poll ${device.ioPoll ? 'on' : 'off'}
        ${recommendation ? `<br>${escapeHtml(recommendation.reason)} ${schedulerButton}` : ''}
        <br>read-ahead <code>${device.readAheadKb ?? '—'} KiB</code> → ${device.readaheadRecommendation?.kb ?? '—'} KiB
        ${readaheadButton}</li>`;
    }).join('');
    return section(t('advIoTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderTcp(panel: TcpPanel | null): string {
    if (!panel) return '';
    const ranked = panel.ranked.map((row, index) => {
      const level: Severity = row.algorithm === panel.recommended ? 'healthy' : index === 0 ? 'suggestion' : 'info';
      const active = row.active ? ` ${severityBadge('healthy')}` : '';
      const apply = row.algorithm !== panel.current
        ? actionButton(t('advApplyTcp', { algo: row.algorithm }), 'applyTcp', `data-algorithm="${escapeHtml(row.algorithm)}"`)
        : '';
      return `<li>${severityBadge(level)} <code>${escapeHtml(row.algorithm)}</code>
        RTT ${row.rttMs?.toFixed(1) ?? '—'}ms · ~${row.throughputMbps ?? '—'} Mbps${active} ${apply}</li>`;
    }).join('');
    return section(t('advTcpTitle'), `
      <p>${escapeHtml(t('advTcpCurrent'))}: <code>${escapeHtml(panel.current)}</code></p>
      <p class="monitor-hint">${escapeHtml(panel.note)}</p>
      <ul class="adv-list">${ranked}</ul>
    `);
  }

export function renderRps(panel: AdvancedSnapshot['rps']): string {
    if (!panel.interfaces.length) return '';
    const rows = panel.interfaces.map(networkInterface => `<li><code>${escapeHtml(networkInterface.iface)}</code> — ${escapeHtml(networkInterface.note)}
      <br><code>rps_cpus example: ${escapeHtml(networkInterface.exampleMask)}</code></li>`).join('');
    return section(t('advRpsTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderTiered(panel: AdvancedSnapshot['tiered']): string {
    if (!panel.hints.length) return '';
    const rows = panel.hints.map(hint => `<li>${severityBadge('info')} <strong>${escapeHtml(hint.tech)}</strong> — ${escapeHtml(hint.note)}</li>`).join('');
    return section(t('advTieredTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

export function renderKernelHz(panel: AdvancedSnapshot['kernelHz']): string {
    if (!panel) return '';
    return section(t('advHzTitle'), `
      <p>${severityBadge(panel.recommendation === 'desktop' ? 'healthy' : 'info')} CONFIG_HZ ≈ <code>${panel.hz ?? 'unknown'}</code>
        · nohz_full ${panel.nohzFull ? 'enabled' : 'disabled'}</p>
      <p class="monitor-hint">${escapeHtml(t('advHzHint'))}</p>
    `);
  }

export function renderCpuCores(cpuCores: AdvancedSnapshot['cpuCores'], autogroup: AdvancedSnapshot['autogroup']): string {
    const rows = cpuCores.cores.map(core => `<li>CPU ${core.cpu}: <code>${core.currentMhz?.toFixed(0) ?? '—'} MHz</code> / ${core.maxMhz?.toFixed(0) ?? '—'} MHz</li>`).join('');
    return section('Per-core frequency & autogroup', `<ul class="adv-list">${rows || '<li>cpufreq unavailable</li>'}</ul><p class="monitor-hint">${escapeHtml(autogroup.explanation)}</p>`);
  }

export function renderIrq(panel: AdvancedSnapshot['irq']): string {
    if (!panel.groups.length) return '';
    return section('IRQ affinity', `<p class="monitor-hint">${panel.cpus} CPUs visible. Never assign an IRQ an empty CPU mask.</p><ul class="adv-list">${panel.groups.map(group => `<li><code>${escapeHtml(group.kind)}</code>: ${group.count} IRQs</li>`).join('')}</ul>`);
  }

export function renderAdvancedHtml(data: AdvancedSnapshot, workload: Workload): string {
  return `
      <div class="adv-toolbar">
        <button type="button" class="action-btn" data-adv-refresh>${escapeHtml(t('advRefresh'))}</button>
      </div>
      ${renderWorkloadPicker(workload)}
      ${renderRealtime(data.realtime)}
      ${renderThp(data.thp)}
      ${renderNuma(data.numa)}
      ${renderModules(data.modules)}
      ${renderBlockIo(data.blockIo)}
      ${renderTcp(data.tcp)}
      ${renderRps(data.rps)}
      ${renderTiered(data.tiered)}
      ${renderKernelHz(data.kernelHz)}
      ${renderCpuCores(data.cpuCores, data.autogroup)}
      ${renderIrq(data.irq)}
    `;
}
