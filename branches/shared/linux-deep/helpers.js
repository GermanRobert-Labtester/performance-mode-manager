// Shared helpers for linux-deep intelligence collectors.
import fs from 'fs/promises';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { assertSafeSystemPath } from '../safe-path.js';

export async function cmd(binary, args, timeout = 12_000) {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

export async function readSys(filePath, encoding = 'utf8') {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return (await fs.readFile(safe, encoding)).trim();
  } catch {
    return null;
  }
}

export async function readProcPid(pid, fileName, encoding = 'utf8') {
  const n = Number.parseInt(pid, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return readSys(path.posix.join('/proc', String(n), fileName), encoding);
}

export async function listProcPids({ max = 512 } = {}) {
  try {
    const entries = await fs.readdir('/proc');
    return entries
      .map(e => Number.parseInt(e, 10))
      .filter(n => Number.isFinite(n) && n > 0)
      .slice(0, max);
  } catch {
    return [];
  }
}

export function parseKeyValueFile(text, { sep = ':', comment = '#' } = {}) {
  const out = {};
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(comment)) continue;
    const idx = trimmed.indexOf(sep);
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + sep.length).trim();
    if (key) out[key] = value;
  }
  return out;
}

export function parseKeyValueColon(text) {
  return parseKeyValueFile(text, { sep: ':' });
}

export function parseKeyValueEquals(text) {
  return parseKeyValueFile(text, { sep: '=' });
}

export function emptyCollector() {
  return { available: false, features: {} };
}

export function makeFeature(status, data = {}, narrative = '', recommendations = []) {
  return {
    status,
    data,
    narrative,
    recommendations: Array.isArray(recommendations) ? recommendations : [recommendations].filter(Boolean),
  };
}

export function mergeCollectorResults(...parts) {
  const features = {};
  let available = false;
  for (const part of parts) {
    if (!part) continue;
    if (part.available) available = true;
    Object.assign(features, part.features ?? {});
  }
  return { available, features };
}

export function classifyLevel(value, { warn = 1, critical = 2 } = {}) {
  if (value >= critical) return 'critical';
  if (value >= warn) return 'warning';
  return 'ok';
}

export function statusFromLevel(level) {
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

export function samplePids(pids, fraction = 0.05, min = 8, max = 64) {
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