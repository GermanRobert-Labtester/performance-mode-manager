// Monitor metric card builders (one renderer per field).
import { type MonitorFieldId } from '../shared/monitor-config.js';
import { formatBytes, formatBytesPerSec, formatUptime, formatPercent, isDefined, truncate } from '../shared/format.js';
import { escapeHtml, bar, emptyState } from './gui-dom.js';
import {
  renderProcessPanel, renderProcessModes,
} from './gui-processes.js';
import { type ProcessViewId } from '../shared/process-views.js';
import { t } from './i18n.js';
import type { MonitorStats, MonitorCard } from './gui-monitor-parse.js';

const empty = (message: string): string => emptyState(message, { icon: '◇' });

const row = (label: string, value: string): string =>
  `<div class="monitor-stat-row"><dt class="monitor-stat-label">${label}</dt><dd class="monitor-stat-value">${value}</dd></div>`;

export function normalizePercents(values: readonly number[] | unknown): number[] {
  if (!Array.isArray(values)) return [];
  return values
    .map(value => (Number.isFinite(value) ? value : Number(value)))
    .filter(value => Number.isFinite(value));
}

export type CardBuilder = (stats: MonitorStats, options: { readonly processView: ProcessViewId }) => Omit<MonitorCard, 'id' | 'short'>;

export const CARDS: Record<MonitorFieldId, CardBuilder> = {
  perCoreCpu(stats: MonitorStats) {
    const cores = normalizePercents(stats?.perCoreCpu);
    const html = cores.length === 0
      ? empty(t('noPerCoreData'))
      : `<div class="monitor-core-grid">${cores.map((pct, i) => `
          <div class="monitor-core">
            <span>${escapeHtml(t('coreLabel', { index: i }))}</span>
            ${bar(pct, { label: t('coreLabel', { index: i }) })}
            <span>${formatPercent(pct, 0)}</span>
          </div>`).join('')}</div>`;
    const peak = cores.length ? Math.max(...cores) : 0;
    return {
      title: t('perCoreCpu'),
      html,
      summary: t('coresPeak', { count: cores.length, peak: peak.toFixed(0) })
    };
  },

  disk(stats: MonitorStats) {
    const d = stats.disk;
    if (!d) return { title: t('rootDisk'), html: empty(t('diskUnavailable')), summary: t('diskNa') };
    return {
      title: t('rootDisk'),
      html: bar(d.usedPercent, { label: t('rootDisk'), precision: 1 })
        + `<dl class="monitor-stat-list">${row(t('used'), formatPercent(d.usedPercent, 1))
        + row(t('usedTotal'), `${formatBytes(d.used)} / ${formatBytes(d.total)}`)}</dl>`,
      summary: `disk ${formatPercent(d.usedPercent, 0)}`
    };
  },

  network(stats: MonitorStats) {
    const net = stats.network;
    return {
      title: t('networkThroughput'),
      html: `<dl class="monitor-stat-list">${
        row(`↓ ${t('download')}`, formatBytesPerSec(net.rxBytesPerSec))
        + row(`↑ ${t('upload')}`, formatBytesPerSec(net.txBytesPerSec))
      }</dl>`,
      summary: `↓${formatBytesPerSec(net.rxBytesPerSec)} ↑${formatBytesPerSec(net.txBytesPerSec)}`
    };
  },

  uptime(stats: MonitorStats) {
    const load = stats.loadAvg;
    return {
      title: t('uptimeLoad'),
      html: `<dl class="monitor-stat-list">${
        row(t('uptime'), formatUptime(stats.uptime))
        + row(t('loadAverage'),
          `${Number(load.one).toFixed(2)} / ${Number(load.five).toFixed(2)} / ${Number(load.fifteen).toFixed(2)}`)
      }</dl>`,
      summary: `up ${formatUptime(stats.uptime)}, load ${Number(load.one).toFixed(2)}`
    };
  },

  cpuDetails(stats: MonitorStats) {
    const cd = stats.cpuDetails;
    const parts = [];
    if (cd.modelName) parts.push(row(t('model'), escapeHtml(cd.modelName)));
    if (isDefined(cd.coreCount)) parts.push(row(t('cores'), escapeHtml(t('logicalCores', { count: cd.coreCount }))));
    if (cd.governor) parts.push(row(t('governor'), `<span class="pill">${escapeHtml(cd.governor)}</span>`));
    if (isDefined(cd.curFreqMhz)) {
      const ghz = (mhz: number): string => (mhz / 1000).toFixed(2);
      parts.push(row(t('frequency'), `${ghz(cd.curFreqMhz)} GHz`
        + ` <small>(min ${cd.minFreqMhz ? ghz(cd.minFreqMhz) : '?'}`
        + ` / max ${cd.maxFreqMhz ? ghz(cd.maxFreqMhz) : '?'})</small>`));
    }
    if (isDefined(cd.turbo)) {
      parts.push(row(t('turboLabel'), cd.turbo
        ? `<span class="pill pill-on">${escapeHtml(t('enabled'))}</span>`
        : `<span class="pill pill-off">${escapeHtml(t('disabled'))}</span>`));
    }
    return {
      title: t('cpuDetails'),
      html: parts.length ? `<dl class="monitor-stat-list">${parts.join('')}</dl>` : empty(t('cpuDetailsUnavailable')),
      summary: isDefined(cd.curFreqMhz)
        ? `${(cd.curFreqMhz / 1000).toFixed(1)}GHz ${cd.governor ?? ''}`.trim()
        : 'cpu n/a'
    };
  },

  memDetails(stats: MonitorStats) {
    const md = stats.memDetails;
    if (!md) return { title: t('memoryBreakdown'), html: empty(t('memoryUnavailable')), summary: t('memNa') };

    const usedPct = md.total > 0 ? (md.used / md.total) * 100 : 0;
    let html = bar(usedPct, { label: t('memoryBreakdown') })
      + `<dl class="monitor-stat-list">${
        row(t('usedTotal'), `${formatBytes(md.used)} / ${formatBytes(md.total)}`)
        + row(t('available'), formatBytes(md.available))
        + row(t('cachedBuffers'), `${formatBytes(md.cached)} / ${formatBytes(md.buffers)}`)
      }`;

    if (md.swapTotal > 0) {
      html += `</dl>${bar((md.swapUsed / md.swapTotal) * 100, { label: t('swap') })}<dl class="monitor-stat-list">`
        + row(t('swapUsedTotal'), `${formatBytes(md.swapUsed)} / ${formatBytes(md.swapTotal)}`);
    } else {
      html += row(t('swap'), t('none'));
    }
    html += '</dl>';
    return { title: t('memoryBreakdown'), html, summary: `ram ${formatPercent(usedPct, 0)}` };
  },

  allDisks(stats: MonitorStats) {
    const disks = stats.allDisks;
    if (disks.length === 0) {
      return { title: t('allFilesystems'), html: empty(t('noFilesystems')), summary: 'no disks' };
    }
    const html = disks.map(d => `
      <div class="monitor-disk">
        <span class="monitor-disk-name" title="${escapeHtml(d.target)}">${escapeHtml(truncate(d.target, 22))}</span>
        ${bar(d.usedPercent, { label: d.target })}
        <span class="monitor-disk-size">${formatBytes(d.usedBytes)} / ${formatBytes(d.sizeBytes)}</span>
      </div>`).join('');
    return {
      title: t('allFilesystems'),
      html,
      summary: t('filesystemsCount', { count: disks.length })
    };
  },

  battery(stats: MonitorStats) {
    const bat = stats.battery;
    if (!bat) {
      return { title: t('battery'), html: empty(t('noBattery')), summary: 'no battery' };
    }
    let html = `<dl class="monitor-stat-list">${row(t('status'), `<span class="pill">${escapeHtml(bat.status)}</span>`)}`;
    if (isDefined(bat.capacity)) {
      html = bar(bat.capacity, { label: t('battery') }) + html + row(t('charge'), formatPercent(bat.capacity, 0));
    }
    if (isDefined(bat.timeRemainingMin)) {
      const hours = Math.floor(bat.timeRemainingMin / 60);
      const mins = bat.timeRemainingMin % 60;
      html += row(bat.status === 'Charging' ? t('timeToFull') : t('timeLeft'), `${hours}h ${mins}m`);
    }
    if (isDefined(bat.powerNowW)) html += row(t('powerDraw'), `${Number(bat.powerNowW).toFixed(2)} W`);
    html += '</dl>';
    return {
      title: t('battery'),
      html,
      summary: isDefined(bat.capacity) ? `batt ${bat.capacity}% ${bat.status}` : `batt ${bat.status}`
    };
  },

  topProcesses(stats: MonitorStats, { processView }: { readonly processView: ProcessViewId }) {
    const procs = stats.topProcesses ?? [];
    return {
      title: t('topProcesses'),
      html: `<div class="monitor-process-modes">${renderProcessModes(processView)}</div>`
        + `<div class="monitor-process-list">${renderProcessPanel(procs, processView)}</div>`,
      summary: procs.length ? t('trackedProcs', { count: procs.length }) : t('noProcs')
    };
  },

  sysInfo(stats: MonitorStats) {
    const si = stats.sysInfo;
    const parts = [];
    if (si.distro) parts.push(row(t('os'), escapeHtml(si.distro)));
    if (si.kernel) parts.push(row(t('kernel'), escapeHtml(si.kernel)));
    if (si.arch) parts.push(row(t('architecture'), escapeHtml(si.arch)));
    if (si.hostname) parts.push(row(t('host'), escapeHtml(si.hostname)));
    return {
      title: t('systemInformation'),
      html: parts.length
        ? `<dl class="monitor-stat-list">${parts.join('')}</dl>`
        : empty(t('sysInfoUnavailable')),
      summary: si.hostname ?? 'system'
    };
  }
};


