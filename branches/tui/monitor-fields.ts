// One builder per System Monitor field. Each returns a self-contained block —
// a title, its rendered lines, and a one-line summary — which the layouts then
// arrange however they like. Splitting them out this way is what lets six
// different layouts reuse the same field logic instead of reimplementing it.

import { formatBytes, formatBytesPerSec, formatUptime, isDefined } from '../shared/format.js';
import { MONITOR_FIELDS } from '../shared/monitor-config.js';
import { plainWidth } from './monitor-render.js';
import { cpuDetails, topProcesses } from './monitor-fields-cpu.js';

function block(id, title, lines, summary) {
  return { id, title, lines, summary };
}

function perCoreCpu(stats, ctx) {
  const cores = stats.perCoreCpu || [];
  const { label, dim, reset } = ctx;
  if (cores.length === 0) {
    return block('perCoreCpu', 'Per-Core CPU Usage',
      [`  ${ctx.warning || dim}!${reset} ${dim}No per-core data available${reset}`],
      'cores n/a');
  }

  // Two columns when they fit; a clipped second column loses the digits that matter.
  const coreLabel = index => label(`  Core ${String(index).padStart(2)}:`);
  const oneWide = plainWidth(ctx.bar(100, 100, coreLabel(0)));
  const twoColumns = ctx.width >= oneWide * 2 + 4;

  const lines = [];
  if (twoColumns) {
    const half = Math.ceil(cores.length / 2);
    for (let i = 0; i < half; i++) {
      const left = ctx.bar(cores[i], 100, coreLabel(i));
      const right = i + half < cores.length
        ? ctx.bar(cores[i + half], 100, coreLabel(i + half))
        : '';
      lines.push(right ? `${left}    ${right}` : left);
    }
  } else {
    cores.forEach((pct, i) => lines.push(ctx.bar(pct, 100, coreLabel(i))));
  }

  const busiest = Math.max(...cores);
  return block('perCoreCpu', 'Per-Core CPU Usage', lines,
    `${cores.length} cores, peak ${busiest.toFixed(0)}%`);
}

function disk(stats, ctx) {
  const { label, dim, reset } = ctx;
  const d = stats.disk;
  if (!d) {
    return block('disk', 'Root Disk (/)',
      [`  ${ctx.warning || dim}!${reset} ${dim}unavailable${reset}`],
      'disk n/a');
  }

  return block('disk', 'Root Disk (/)', [
    ctx.bar(d.usedPercent, 100, label('  Usage:  ')),
    `  ${label('Used:')} ${ctx.value(formatBytes(d.used))}  ` +
    `${label('Avail:')} ${ctx.value(formatBytes(d.total - d.used))}  ` +
    `${label('Total:')} ${ctx.value(formatBytes(d.total))}`
  ], `disk ${d.usedPercent.toFixed(0)}%`);
}

function network(stats, ctx) {
  const { label } = ctx;
  const net = stats.network || { rxBytesPerSec: 0, txBytesPerSec: 0 };
  return block('network', 'Network Throughput', [
    `  ${label('▼ Down:')} ${ctx.value(formatBytesPerSec(net.rxBytesPerSec).padStart(10))}   ` +
    `${label('▲ Up:')} ${ctx.value(formatBytesPerSec(net.txBytesPerSec).padStart(10))}`
  ], `↓${formatBytesPerSec(net.rxBytesPerSec)} ↑${formatBytesPerSec(net.txBytesPerSec)}`);
}

function uptime(stats, ctx) {
  const { label } = ctx;
  const load = stats.loadAvg || { one: 0, five: 0, fifteen: 0 };
  return block('uptime', 'Uptime & System Load', [
    `  ${label('Uptime:')}  ${ctx.value(formatUptime(stats.uptime))}`,
    `  ${label('Load avg:')} ${ctx.value(load.one.toFixed(2))} (1m)  ` +
    `${ctx.value(load.five.toFixed(2))} (5m)  ` +
    `${ctx.value(load.fifteen.toFixed(2))} (15m)`
  ], `up ${formatUptime(stats.uptime)}, load ${load.one.toFixed(2)}`);
}

function memDetails(stats, ctx) {
  const { label, dim, reset } = ctx;
  const md = stats.memDetails;
  if (!md) return block('memDetails', 'Memory Breakdown', [`  ${dim}unavailable${reset}`], 'mem n/a');

  const usedPct = md.total > 0 ? (md.used / md.total) * 100 : 0;
  const lines = [
    ctx.bar(usedPct, 100, label('  RAM:    ')),
    `  ${label('Used:')}     ${ctx.value(formatBytes(md.used).padStart(8))}   ` +
    `${label('Free:')}  ${ctx.value(formatBytes(md.free).padStart(8))}   ` +
    `${label('Total:')} ${ctx.value(formatBytes(md.total))}`,
    `  ${label('Cached:')}   ${ctx.value(formatBytes(md.cached).padStart(8))}   ` +
    `${label('Bufs:')}  ${ctx.value(formatBytes(md.buffers).padStart(8))}   ` +
    `${label('Avail:')} ${ctx.value(formatBytes(md.available))}`
  ];

  if (md.swapTotal > 0) {
    lines.push(ctx.bar((md.swapUsed / md.swapTotal) * 100, 100, label('  Swap:   ')));
    lines.push(
      `  ${label('Swap Used:')} ${ctx.value(formatBytes(md.swapUsed).padStart(8))}   ` +
      `${label('Swap Free:')} ${ctx.value(formatBytes(md.swapFree))}   ` +
      `${label('Total:')} ${ctx.value(formatBytes(md.swapTotal))}`
    );
  } else {
    lines.push(`  ${label('Swap:')} ${dim}none / unavailable${reset}`);
  }

  return block('memDetails', 'Memory Breakdown', lines, `ram ${usedPct.toFixed(0)}%`);
}

function allDisks(stats, ctx) {
  const { label, dim, reset } = ctx;
  const disks = stats.allDisks || [];
  if (disks.length === 0) {
    return block('allDisks', 'All Filesystems', [`  ${dim}No real filesystems found${reset}`], 'no disks');
  }

  const lines = [];
  disks.forEach(d => {
    const name = d.target.length > 18 ? `…${d.target.slice(-15)}` : d.target;
    lines.push(ctx.bar(d.usedPercent, 100, label(`  ${name.padEnd(18)}`)));
    lines.push(
      `  ${dim}${' '.repeat(20)}Used: ${formatBytes(d.usedBytes).padStart(8)}  ` +
      `Avail: ${formatBytes(d.availBytes).padStart(8)}  ` +
      `Total: ${formatBytes(d.sizeBytes)}${reset}`
    );
  });
  return block('allDisks', 'All Filesystems', lines, `${disks.length} filesystems`);
}

function batteryStatusColor(status: string, theme, dim: string): string {
  if (status === 'Charging') return theme.success;
  if (status === 'Full') return theme.info;
  if (status === 'Discharging') return theme.warning;
  return dim;
}

function battery(stats, ctx) {
  const { label, dim, reset, theme } = ctx;
  const bat = stats.battery;
  if (!bat) {
    return block('battery', 'Battery', [`  ${dim}No battery detected (desktop system)${reset}`], 'no battery');
  }

  const statusColor = batteryStatusColor(bat.status, theme, dim);
  const lines = [`  ${label('Status:')}   ${statusColor}${bat.status}${reset}`];
  if (isDefined(bat.capacity)) {
    lines.push(ctx.bar(bat.capacity, 100, label('  Charge: ')));
  }
  if (isDefined(bat.timeRemainingMin)) {
    const hours = Math.floor(bat.timeRemainingMin / 60);
    const mins = bat.timeRemainingMin % 60;
    const name = bat.status === 'Charging' ? 'Time to full' : 'Time left';
    lines.push(`  ${label(`${name}:`)} ${ctx.value(`${hours}h ${mins}m`)}`);
  }
  if (isDefined(bat.powerNowW)) {
    lines.push(`  ${label('Power draw:')} ${ctx.value(`${bat.powerNowW.toFixed(2)} W`)}`);
  }

  const summary = isDefined(bat.capacity) ? `batt ${bat.capacity}% ${bat.status}` : `batt ${bat.status}`;
  return block('battery', 'Battery', lines, summary);
}

function sysInfo(stats, ctx) {
  const { label } = ctx;
  const si = stats.sysInfo || {};
  const lines = [];
  if (si.distro) lines.push(`  ${label('OS:')}       ${ctx.value(si.distro)}`);
  if (si.kernel) lines.push(`  ${label('Kernel:')}   ${ctx.value(si.kernel)}`);
  if (si.arch) lines.push(`  ${label('Arch:')}     ${ctx.value(si.arch)}`);
  if (si.hostname) lines.push(`  ${label('Host:')}     ${ctx.value(si.hostname)}`);
  lines.push(`  ${label('Node.js:')}  ${ctx.value(process.version)}`);
  lines.push(
    `  ${label('PID:')}      ${ctx.value(String(process.pid))}  ` +
    `${label('UID:')} ${ctx.value(process.getuid ? String(process.getuid()) : 'n/a')}`
  );
  return block('sysInfo', 'System Information', lines, si.hostname || 'system');
}

const BUILDERS = {
  perCoreCpu, disk, network, uptime, cpuDetails,
  memDetails, allDisks, battery, topProcesses, sysInfo
};

// Builds only the enabled fields, in the canonical order, so a layout never has
// to know which fields exist or how they are ordered.
export function buildFieldBlocks(stats, enabled, ctx, opts = {}) {
  if (!stats) return [];
  return MONITOR_FIELDS
    .filter(field => enabled[field.id])
    .map(field => BUILDERS[field.id](stats, ctx, opts))
    .filter(Boolean);
}

export default { buildFieldBlocks };
