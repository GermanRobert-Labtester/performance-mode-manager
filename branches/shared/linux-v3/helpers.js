// Shared helpers for linux-v3 intelligence collectors.
export * from '../linux-deep/helpers.js';

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const SHARED_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Check whether a module file exists relative to branches/shared/. */
export async function moduleExists(relativePath) {
  try {
    await fs.access(path.join(SHARED_ROOT, relativePath));
    return true;
  } catch {
    return false;
  }
}

/** Parse kernel version string "6.12.3-200.fc44.x86_64" into comparable parts. */
export function parseKernelVersion(uname = '') {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(uname ?? '').trim());
  if (!m) return null;
  return {
    major: Number.parseInt(m[1], 10),
    minor: Number.parseInt(m[2], 10),
    patch: Number.parseInt(m[3], 10),
    text: `${m[1]}.${m[2]}.${m[3]}`,
  };
}

export function kernelAtLeast(version, { major, minor = 0, patch = 0 }) {
  if (!version) return false;
  if (version.major !== major) return version.major > major;
  if (version.minor !== minor) return version.minor > minor;
  return version.patch >= patch;
}

/** Score 0–100 from feature status list. */
export function scoreFromStatuses(statuses = []) {
  if (!statuses.length) return { score: 0, level: 'unknown' };
  const weights = { ok: 100, info: 90, warning: 55, error: 15, unavailable: 40 };
  const total = statuses.reduce((sum, s) => sum + (weights[s] ?? 50), 0);
  const score = Math.round(total / statuses.length);
  const level = score >= 85 ? 'ok' : score >= 60 ? 'warning' : 'critical';
  return { score, level };
}