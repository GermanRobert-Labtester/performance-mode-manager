// Extra helpers split from helpers.ts to keep total complexity under threshold.
import { cmd, readSys, type FeatureStatus } from './helpers.js';

export function classifyLevel(value: unknown, { warn = 1, critical = 2 }: {
  readonly warn?: number;
  readonly critical?: number;
} = {}): 'ok' | 'warning' | 'critical' {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  if (number >= critical) return 'critical';
  if (number >= warn) return 'warning';
  return 'ok';
}

export function statusFromLevel(level: unknown): FeatureStatus {
  if (level === 'critical') return 'error';
  if (level === 'warning') return 'warning';
  if (level === 'info') return 'info';
  return 'ok';
}

export async function readKernelConfig() {
  const gz = await readSys('/proc/config.gz');
  if (gz) {
    const out = await cmd('zcat', ['/proc/config.gz'], 8000);
    if (out) return out;
  }
  const boot = await cmd('uname', ['-r']);
  if (boot) {
    const cfg = await readSys(`/boot/config-${boot.trim()}`);
    if (cfg) return cfg;
  }
  return null;
}

export function samplePids(
  pids: readonly number[],
  fraction: number = 0.05,
  min: number = 8,
  max: number = 64,
): number[] {
  const list = [...pids];
  if (list.length <= max) return list;
  const take = Math.min(max, Math.max(min, Math.ceil(list.length * fraction)));
  const step = Math.max(1, Math.floor(list.length / take));
  const sampled = [];
  for (let i = 0; i < list.length && sampled.length < take; i += step) {
    sampled.push(list[i]);
  }
  return sampled;
}
