// parseMonitorStats + process/kernel event parsing for the monitor panel.
import { isJsonObject } from '../shared/safe-json.js';
import type { CorrelationEvent } from '../shared/monitoring/correlate.js';
import type { MonitorStats } from './gui-monitor-parse.js';

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function textValue(value: unknown, maxLength = 1_000): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function parseProcesses(value: unknown): MonitorStats['topProcesses'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const pid = finiteNumber(candidate.pid, -1);
    if (!Number.isSafeInteger(pid) || pid <= 0) return [];
    return [{
      pid,
      name: textValue(candidate.name, 2_000) || '?',
      user: textValue(candidate.user, 128) || '?',
      rss: Math.max(0, finiteNumber(candidate.rss)),
      cpu: Math.max(0, finiteNumber(candidate.cpu)),
      nice: finiteNumber(candidate.nice, candidate.realtime === true ? -21 : 0),
      realtime: candidate.realtime === true,
      killable: candidate.killable !== false && pid > 1,
    }];
  });
}

function parseDisk(value: unknown): MonitorStats['disk'] {
  if (!isJsonObject(value)) return null;
  return {
    usedPercent: Math.max(0, Math.min(100, finiteNumber(value.usedPercent))),
    total: Math.max(0, finiteNumber(value.total)),
    used: Math.max(0, finiteNumber(value.used)),
  };
}

function parseMemDetails(value: unknown): MonitorStats['memDetails'] {
  if (!isJsonObject(value)) return null;
  return {
    total: Math.max(0, finiteNumber(value.total)),
    used: Math.max(0, finiteNumber(value.used)),
    available: Math.max(0, finiteNumber(value.available)),
    cached: Math.max(0, finiteNumber(value.cached)),
    buffers: Math.max(0, finiteNumber(value.buffers)),
    swapTotal: Math.max(0, finiteNumber(value.swapTotal)),
    swapUsed: Math.max(0, finiteNumber(value.swapUsed)),
  };
}

function parseAllDisks(value: unknown): MonitorStats['allDisks'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const target = textValue(candidate.target, 500);
    if (!target) return [];
    return [{
      target,
      usedPercent: Math.max(0, Math.min(100, finiteNumber(candidate.usedPercent))),
      usedBytes: Math.max(0, finiteNumber(candidate.usedBytes)),
      sizeBytes: Math.max(0, finiteNumber(candidate.sizeBytes)),
    }];
  });
}

function parseBattery(value: unknown): MonitorStats['battery'] {
  if (!isJsonObject(value)) return null;
  return {
    status: textValue(value.status, 100) || 'Unknown',
    capacity: nullableNumber(value.capacity),
    timeRemainingMin: nullableNumber(value.timeRemainingMin),
    powerNowW: nullableNumber(value.powerNowW),
  };
}

export function parseMonitorStats(value: unknown): MonitorStats | null {
  if (!isJsonObject(value)) return null;
  const perCoreCpu = Array.isArray(value.perCoreCpu)
    ? value.perCoreCpu.slice(0, 512).flatMap((candidate) => {
      const number = nullableNumber(candidate);
      return number === null ? [] : [Math.max(0, Math.min(100, number))];
    })
    : [];
  const network = isJsonObject(value.network) ? value.network : {};
  const loadAvg = isJsonObject(value.loadAvg) ? value.loadAvg : {};
  const cpu = isJsonObject(value.cpuDetails) ? value.cpuDetails : {};
  const memDetails = parseMemDetails(value.memDetails);
  const sysInfoValue = isJsonObject(value.sysInfo) ? value.sysInfo : {};
  const aggregateCpu = perCoreCpu.length
    ? perCoreCpu.reduce((sum, current) => sum + current, 0) / perCoreCpu.length
    : 0;
  const aggregateRam = memDetails && memDetails.total > 0 ? (memDetails.used / memDetails.total) * 100 : 0;
  return {
    cpu: aggregateCpu,
    ram: Math.max(0, Math.min(100, aggregateRam)),
    perCoreCpu,
    disk: parseDisk(value.disk),
    network: {
      rxBytesPerSec: Math.max(0, finiteNumber(network.rxBytesPerSec)),
      txBytesPerSec: Math.max(0, finiteNumber(network.txBytesPerSec)),
    },
    uptime: Math.max(0, finiteNumber(value.uptime)),
    loadAvg: { one: finiteNumber(loadAvg.one), five: finiteNumber(loadAvg.five), fifteen: finiteNumber(loadAvg.fifteen) },
    cpuDetails: {
      modelName: textValue(cpu.modelName, 500),
      coreCount: nullableNumber(cpu.coreCount),
      governor: textValue(cpu.governor, 100),
      curFreqMhz: nullableNumber(cpu.curFreqMhz),
      minFreqMhz: nullableNumber(cpu.minFreqMhz),
      maxFreqMhz: nullableNumber(cpu.maxFreqMhz),
      turbo: typeof cpu.turbo === 'boolean' ? cpu.turbo : null,
    },
    memDetails,
    allDisks: parseAllDisks(value.allDisks),
    battery: parseBattery(value.battery),
    topProcesses: parseProcesses(value.topProcesses),
    sysInfo: {
      distro: textValue(sysInfoValue.distro, 500), kernel: textValue(sysInfoValue.kernel, 300),
      arch: textValue(sysInfoValue.arch, 100), hostname: textValue(sysInfoValue.hostname, 300),
    },
  };
}

export function parseKernelEvents(value: unknown): CorrelationEvent[] {
  if (!isJsonObject(value) || !Array.isArray(value.events)) return [];
  return value.events.slice(0, 2_000).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const timestamp = nullableNumber(candidate.timestamp);
    if (timestamp === null) return [];
    return [{
      timestamp,
      message: textValue(candidate.message, 4_000), summary: textValue(candidate.summary, 2_000),
      comm: textValue(candidate.comm, 300), priority: textValue(candidate.priority, 80),
      severity: textValue(candidate.severity, 80), valueDelta: nullableNumber(candidate.valueDelta) ?? undefined,
    }];
  });
}
