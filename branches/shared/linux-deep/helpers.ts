// Shared helpers for linux-deep intelligence collectors.
import fs from 'fs/promises';
import path from 'path';
import { execFileAsync } from '../exec.js';
import { readSys } from '../sys-read.js';

export type FeatureStatus = 'ok' | 'info' | 'warning' | 'error' | 'unavailable';

export interface RuntimeFeature {
  readonly status: FeatureStatus;
  readonly data: unknown;
  readonly narrative: string;
  readonly recommendations: string[];
}

export type FeatureMap = Record<number, RuntimeFeature>;

export interface CollectorResult {
  readonly available: boolean;
  readonly features: FeatureMap;
}

function featureStatus(value: unknown): FeatureStatus {
  return value === 'ok' || value === 'warning' || value === 'error' || value === 'unavailable'
    ? value
    : 'info';
}

export async function cmd(binary: string, args: string[], timeout: number = 12_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

/**
 * Like `cmd`, but keeps stdout when the command exits non-zero.
 *
 * For most commands a non-zero exit means the output cannot be trusted, which is
 * why `cmd` discards it. `find` is the exception: it exits 1 whenever any
 * directory was unreadable, and on a normal system one always is — /usr holds
 * root-only subtrees. Treating that as total failure discarded a complete and
 * correct result, so the SUID audit reported "0 setuid/setgid binaries" with an
 * "ok" status on a machine with 53 of them.
 *
 * Use only where partial output is meaningful and the exit code is not the
 * signal being read.
 */
export async function cmdAllowingPartial(binary: string, args: string[], timeout: number = 12_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    // execFileAsync attaches the captured streams to the rejection.
    const partial = (error as { readonly stdout?: unknown }).stdout;
    return typeof partial === 'string' && partial.length > 0 ? partial : null;
  }
}

// Re-exported so the linux-v3…v7 helper barrels (`export * from
// '../linux-deep/helpers.js'`) keep resolving `readSys` unchanged.
export { readSys };

export async function readProcPid(pid: unknown, fileName: string, encoding: BufferEncoding = 'utf8'): Promise<string | null> {
  const n = Number.parseInt(String(pid ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return readSys(path.posix.join('/proc', String(n), fileName), encoding);
}

export async function listProcPids({ max = 512 }: { readonly max?: number } = {}): Promise<number[]> {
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

export function parseKeyValueFile(text: unknown, { sep = ':', comment = '#' }: {
  readonly sep?: string;
  readonly comment?: string;
} = {}): Record<string, string> {
  const out: Record<string, string> = {};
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

export function parseKeyValueColon(text: unknown): Record<string, string> {
  return parseKeyValueFile(text, { sep: ':' });
}

export function parseKeyValueEquals(text: unknown): Record<string, string> {
  return parseKeyValueFile(text, { sep: '=' });
}

export function emptyCollector(): CollectorResult {
  return { available: false, features: {} };
}

export function makeFeature(
  status: unknown,
  data: unknown = {},
  narrative: unknown = '',
  recommendations: unknown = [],
): RuntimeFeature {
  const normalizedRecommendations = Array.isArray(recommendations) ? recommendations : [recommendations];
  return {
    status: featureStatus(status),
    data,
    narrative: typeof narrative === 'string' ? narrative : String(narrative ?? ''),
    recommendations: normalizedRecommendations
      .filter((item): item is string => typeof item === 'string' && item.trim() !== ''),
  };
}

/** Emit a full feature-id range with a shared collector result set. */
export function fillFeatureRange(
  start: number,
  end: number,
  builder: (id: number) => RuntimeFeature | null | undefined,
): FeatureMap {
  const features: FeatureMap = {};
  for (let id = start; id <= end; id += 1) {
    const built = builder(id);
    if (built) features[id] = built;
  }
  return features;
}

export type FeatureOrGuidanceArgs = {
  readonly id?: number;
  readonly live: boolean;
  readonly status: unknown;
  readonly data?: unknown;
  readonly narrative?: unknown;
  readonly recommendations?: unknown;
};

/**
 * Canonical feature-or-guidance helper (shared by linux-v5/v6/v7).
 * When not live, marks the row guidance-only so collectors never present
 * offline heuristics as live sysfs state. `id` is optional for call-site
 * symmetry with collectors that pass the feature number.
 */
export function featureOrGuidance({
  live,
  status,
  data = {},
  narrative = '',
  recommendations = [],
}: FeatureOrGuidanceArgs): RuntimeFeature {
  if (live) {
    return makeFeature(status, data, narrative, recommendations);
  }
  const fields = typeof data === 'object' && data !== null && !Array.isArray(data)
    ? data as Record<string, unknown>
    : {};
  return makeFeature(
    status === 'unavailable' ? 'info' : status,
    { ...fields, guidanceOnly: true },
    narrative,
    recommendations,
  );
}

export function mergeCollectorResults(...parts: ReadonlyArray<CollectorResult | null | undefined>): CollectorResult {
  const features: FeatureMap = {};
  let available = false;
  for (const part of parts) {
    if (!part) continue;
    if (part.available) available = true;
    Object.assign(features, part.features ?? {});
  }
  return { available, features };
}


/** Run collectors in parallel and merge into one CollectorResult. */
export async function collectMerged(
  ...fns: ReadonlyArray<() => Promise<CollectorResult | null | undefined>>
): Promise<CollectorResult> {
  const parts = await Promise.all(fns.map(fn => fn()));
  return mergeCollectorResults(...parts);
}

export {
  classifyLevel,
  statusFromLevel,
  readKernelConfig,
  samplePids,
} from './helpers-extra.js';

