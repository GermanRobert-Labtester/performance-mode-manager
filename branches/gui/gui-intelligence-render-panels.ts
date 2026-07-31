// Network + storage HTML builders; re-exports core panel renderers.
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  actionButton,
  parseIntelligenceAction,
} from './gui-intelligence-parse.js';
import type {
  NetworkView,
  StorageView,
  SystemIntelligenceView,
} from './gui-intelligence-parse.js';

export {
  renderMemory,
  renderBootPlot,
  renderBoot,
  renderThermalSparkline,
  renderCpuThermal,
} from './gui-intelligence-render-core.js';

export function renderNetwork(data: SystemIntelligenceView, network: NetworkView | null): string {
  if (!network) return section(t('intelNetworkTitle'), `<p class="monitor-hint">${escapeHtml(t('intelUnavailable'))}</p>`);
  const dns = network.dns.map(row =>
    `<li>${escapeHtml(row.label)}: ${row.ok ? `${row.latencyMs?.toFixed(0) ?? '—'}ms` : escapeHtml(t('intelDnsFailed'))}</li>`).join('');
  const hints = network.bottleneckHints.map(hint => `<li>${escapeHtml(hint)}</li>`).join('');
  const sysctl = network.sysctlRecommendations.slice(0, 5).map(row =>
    `<li>${escapeHtml(row.key)}: ${escapeHtml(row.current)} → ${escapeHtml(row.value)}</li>`).join('');
  const fix = parseIntelligenceAction('applyNetworkSysctl', {}, data);
  const sysctlButton = fix ? actionButton(t('intelApplyNetworkSysctl'), 'applyNetworkSysctl') : '';
  const wifi = network.wifi
    ? `${escapeHtml(network.wifi.iface)}: ${network.wifi.signalDbm ?? '—'} dBm${network.wifi.txBitrate ? ` · ${escapeHtml(network.wifi.txBitrate)}` : ''}`
    : escapeHtml(t('intelNoWifi'));
  return section(t('intelNetworkTitle'), `
      <p class="monitor-hint">${escapeHtml(t('intelGateway'))}: ${escapeHtml(network.gateway)}${network.gatewayRttMs !== null ? ` · ${network.gatewayRttMs.toFixed(1)}ms RTT` : ''}</p>
      <p class="monitor-hint">${escapeHtml(t('intelWifi'))}: ${wifi}</p>
      <p class="monitor-hint">${escapeHtml(t('intelThroughput'))}: ${network.throughputMbps !== null ? `${network.throughputMbps.toFixed(1)} Mb/s` : '—'}</p>
      ${dns ? `<p class="monitor-hint">${escapeHtml(t('intelDns'))}</p><ul>${dns}</ul>` : ''}
      ${hints ? `<p class="monitor-hint">${escapeHtml(t('intelBottleneck'))}</p><ul>${hints}</ul>` : ''}
      ${sysctl ? `<p class="monitor-hint">${escapeHtml(t('intelSysctlRecs'))}</p><ul>${sysctl}</ul>${sysctlButton}` : ''}
      ${network.sysctlDropInFilename ? `<p class="monitor-hint">${escapeHtml(t('intelSysctlDropIn'))}: ${escapeHtml(network.sysctlDropInFilename)}</p>` : ''}`);
}

export function renderStorage(data: SystemIntelligenceView, storage: StorageView | null): string {
  const devices = (storage?.devices ?? []).map((device) => {
    const fix = parseIntelligenceAction('applyIoScheduler', {
      device: device.name, scheduler: device.recommendation.suggested,
    }, data);
    const button = device.needsChange && fix
      ? actionButton(t('intelApplyScheduler'), 'applyIoScheduler', `data-device="${escapeHtml(device.name)}" data-scheduler="${escapeHtml(device.recommendation.suggested)}"`)
      : '';
    return `<div class="service-item"><div class="item-info"><span class="item-name">${escapeHtml(device.name)} <span class="item-description">${escapeHtml(device.deviceClass)}</span></span>
        <span class="item-description">${escapeHtml(t('intelScheduler'))}: ${escapeHtml(device.scheduler)}${device.needsChange ? ` → ${escapeHtml(device.recommendation.suggested)}` : ''}</span>
        ${device.needsChange ? `<span class="item-description">${escapeHtml(device.recommendation.reason)}</span>` : ''}${button}</div></div>`;
  }).join('');
  const fstrim = storage?.fstrim;
  const fstrimLine = fstrim ? `${escapeHtml(t('intelFstrim'))}: ${fstrim.healthy ? t('intelActive') : t('intelInactive')}` : '';
  const fstrimButton = fstrim && !fstrim.healthy ? actionButton(t('intelEnableFstrim'), 'enableTimer', 'data-timer="fstrim"') : '';
  const latency = (storage?.ioLatency ?? []).slice(0, 5).map(sample =>
    `<li>${escapeHtml(sample.device)}: util ${sample.utilPercent?.toFixed(1) ?? '—'}%, read ${sample.avgReadLatencyMs?.toFixed(2) ?? '—'}ms, write ${sample.avgWriteLatencyMs?.toFixed(2) ?? '—'}ms, q ${sample.avgQueueLatencyMs?.toFixed(2) ?? '—'}ms</li>`).join('');
  const fragmentation = storage?.fragmentation;
  const fragmentLine = fragmentation
    ? `${escapeHtml(t('intelFragmentation'))}: ${fragmentation.extentCount ?? '—'} extents, ${fragmentation.fragmentedPercent?.toFixed(1) ?? '—'}% fragmented (${escapeHtml(fragmentation.path)})`
    : '';
  return section(t('intelStorageTitle'), `
      <p class="monitor-hint">${fstrimLine} ${fstrimButton}</p>${fragmentLine ? `<p class="monitor-hint">${fragmentLine}</p>` : ''}
      ${latency ? `<p class="monitor-hint">${escapeHtml(t('intelIoLatency'))}</p><ul>${latency}</ul>` : ''}<div class="services-list">${devices}</div>`);
}
