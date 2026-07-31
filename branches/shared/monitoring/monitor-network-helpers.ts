// Network interface selection and throughput helpers for MonitorService.

import type { NetworkSample, NetworkThroughput } from './monitor-service-types.js';

export function defaultRouteIface(routeContent: string): string | null {
  for (const line of routeContent.split('\n').slice(1)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 4 || fields[1] !== '00000000') continue;
    const flags = parseInt(fields[3], 16);
    if ((flags & 0x1) === 0) continue;
    return fields[0] ?? null;
  }
  return null;
}

export function busiestNetIface(
  netContent: string,
  isUp: (iface: string) => boolean | Promise<boolean>,
): string | null | Promise<string | null> {
  // Synchronous path when isUp is sync; async path when Promise-returning.
  const lines = netContent.split('\n').slice(2);
  const candidates: Array<{ iface: string; rxBytes: number }> = [];
  for (const line of lines) {
    const [ifaceRaw, rest] = line.split(':');
    if (!ifaceRaw || !rest) continue;
    const iface = ifaceRaw.trim();
    if (iface === 'lo' || !iface) continue;
    const fields = rest.trim().split(/\s+/).map(Number);
    candidates.push({ iface, rxBytes: fields[0] || 0 });
  }

  const first = isUp(candidates[0]?.iface ?? '');
  if (first instanceof Promise) {
    return pickBusiestAsync(candidates, isUp as (iface: string) => Promise<boolean>);
  }
  let best: string | null = null;
  let bestBytes = -1;
  for (const candidate of candidates) {
    if (!isUp(candidate.iface)) continue;
    if (candidate.rxBytes > bestBytes) {
      bestBytes = candidate.rxBytes;
      best = candidate.iface;
    }
  }
  return best;
}

async function pickBusiestAsync(
  candidates: readonly { iface: string; rxBytes: number }[],
  isUp: (iface: string) => Promise<boolean>,
): Promise<string | null> {
  let best: string | null = null;
  let bestBytes = -1;
  for (const candidate of candidates) {
    if (!(await isUp(candidate.iface))) continue;
    if (candidate.rxBytes > bestBytes) {
      bestBytes = candidate.rxBytes;
      best = candidate.iface;
    }
  }
  return best;
}

export function parseNetDevLine(netContent: string, iface: string): { rx: number; tx: number } | null {
  const line = netContent.split('\n').find(l => l.trim().startsWith(`${iface}:`));
  if (!line) return null;
  const [, rest] = line.split(':');
  if (!rest) return null;
  const fields = rest.trim().split(/\s+/).map(Number);
  return { rx: fields[0] || 0, tx: fields[8] || 0 };
}

export function throughputFromSamples(
  previous: NetworkSample | null,
  current: { rx: number; tx: number; timestamp: number },
): NetworkThroughput {
  if (!previous || current.rx < previous.rx || current.tx < previous.tx) {
    return { rxBytesPerSec: 0, txBytesPerSec: 0 };
  }
  const elapsedSec = (current.timestamp - previous.timestamp) / 1000;
  if (elapsedSec <= 0) return { rxBytesPerSec: 0, txBytesPerSec: 0 };
  return {
    rxBytesPerSec: Math.max(0, (current.rx - previous.rx) / elapsedSec),
    txBytesPerSec: Math.max(0, (current.tx - previous.tx) / elapsedSec),
  };
}

export function isPseudoFilesystem(source: string, target: string): boolean {
  const pseudoSource = source.startsWith('tmpfs') || source.startsWith('devtmpfs')
    || source.startsWith('udev') || source.startsWith('none');
  const pseudoTarget = target.startsWith('/proc') || target.startsWith('/sys')
    || target.startsWith('/dev/') || target.startsWith('/run');
  return pseudoSource || pseudoTarget;
}
