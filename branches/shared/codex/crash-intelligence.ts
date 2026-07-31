// Crash report aggregator + kernel oops pattern matcher.

import {
  matchKernelOops,
  hashOopsSignature,
  type KernelOopsMatch,
} from './oops-pattern-database.js';

export { matchKernelOops, hashOopsSignature };

export interface CrashEntry {
  readonly source: string;
  readonly id?: string;
  readonly timestamp: number | string | null;
  readonly summary: string;
  readonly match?: KernelOopsMatch | null;
  readonly signature: string;
  readonly raw?: string;
  readonly signal?: string | null;
  readonly comm?: string | null;
  readonly count?: number;
}

export interface CrashTimelineItem {
  readonly source?: string;
  readonly timestamp?: unknown;
  readonly signature?: string;
  readonly summary?: string;
  readonly comm?: string | null;
  readonly signal?: string | null;
  readonly raw?: string;
}

export interface CrashAction {
  readonly id: string;
  readonly label: string;
  readonly risk: 'low' | 'medium';
  readonly fix?: string;
  readonly cve?: string;
}

export function parseCoredumpctlList(text: unknown) {
  const rows: Array<{
    time: string;
    pid: number;
    uid: number;
    signal: string;
    comm: string;
    hasCoredump: boolean;
  }> = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    rows.push({
      time: `${cols[0]} ${cols[1]}`,
      pid: Number.parseInt(cols[2], 10),
      uid: Number.parseInt(cols[3], 10),
      signal: cols[4],
      comm: cols[5] ?? 'unknown',
      hasCoredump: !/—|-/.test(cols[cols.length - 1] ?? ''),
    });
  }
  return rows;
}

export function parseCrashJournal(text: unknown) {
  const events: Array<{
    raw: string;
    signal: string | null;
    comm: string | null;
    source: 'journal';
  }> = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/segfault|SIGSEGV|SIGABRT|killed process|OOM/i.test(line)) {
      const sig = /SIG(\w+)/.exec(line);
      const comm = /comm[=:]\s*"?([^"\s]+)/i.exec(line);
      events.push({
        raw: line.trim(),
        signal: sig ? `SIG${sig[1]}` : null,
        comm: comm?.[1] ?? null,
        source: 'journal',
      });
    }
  }
  return events;
}

export function extractJournalLineTimestamp(line: unknown): number | null {
  const text = String(line ?? '').trim();
  if (!text) return null;
  const iso = /^(\d{4}-\d{2}-\d{2}T[\d:.+-]+)/.exec(text);
  if (iso) {
    const ts = Date.parse(iso[1]);
    if (Number.isFinite(ts)) return ts;
  }
  const legacy = /^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/.exec(text);
  if (legacy) {
    const ts = Date.parse(legacy[1]);
    if (Number.isFinite(ts)) return ts;
  }
  return null;
}

function parseCoredumpTimestamp(text: string): number | null {
  const coredump = /^(\w{3}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/.exec(text);
  if (!coredump) return null;
  const ts = Date.parse(coredump[1].replace(/^(\w{3})\s+/, ''));
  return Number.isFinite(ts) ? ts : null;
}

export function parseCrashTimestamp(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const text = String(raw).trim();
  if (!text) return null;
  return extractJournalLineTimestamp(text)
    ?? (Number.isFinite(Date.parse(text)) ? Date.parse(text) : null)
    ?? parseCoredumpTimestamp(text);
}

function normalizeTimelineTimestamp(value: unknown): number | null {
  const parsed = parseCrashTimestamp(value);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
}

export function unifyCrashTimeline(sources: readonly (readonly CrashTimelineItem[])[] = []) {
  const seen = new Set<string>();
  return sources
    .flat()
    .map(item => {
      const row = item as CrashTimelineItem & {
        time?: unknown;
        comm?: unknown;
        signal?: unknown;
        pid?: unknown;
        raw?: unknown;
      };
      // Accept raw coredumpctl/journal shapes (time/comm/signal) not just
      // pre-normalized timeline items.
      const timestamp = normalizeTimelineTimestamp(row.timestamp ?? row.time ?? row.raw);
      const summary = row.summary
        ?? (row.comm != null ? `${String(row.comm)} ${String(row.signal ?? '')}`.trim() : undefined)
        ?? (typeof row.raw === 'string' ? row.raw.slice(0, 80) : undefined);
      const signature = row.signature
        ?? (row.comm != null || row.signal != null
          ? `${row.comm ?? 'unknown'}:${row.signal ?? '?'}:${row.pid ?? ''}`
          : summary);
      return { ...item, timestamp, summary, signature };
    })
    .filter(item => {
      const key = `${item.source ?? ''}|${item.signature ?? item.summary ?? ''}|${item.timestamp ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

export function extractOopsFrames(text: unknown): string[] {
  const frames: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*\[\s*[\d.]+\]\s+(\w+)/.exec(line)
      ?? /^\s*(\w+)\+0x/.exec(line)
      ?? /\b(\w+)\+0x[0-9a-f]+\//i.exec(line);
    if (m) frames.push(m[1]);
  }
  return frames.slice(0, 5);
}

export function buildCrashActions(
  entry: { readonly match?: KernelOopsMatch | null },
): CrashAction[] {
  const actions: CrashAction[] = [];
  const m = entry.match;
  if (!m?.matched) {
    actions.push({ id: 'view-raw', label: 'View raw trace', risk: 'low' });
    return actions;
  }
  const pattern = m.pattern;
  if (m.recommendation) {
    actions.push({ id: 'apply-suggested', label: m.recommendation, risk: 'medium', fix: m.recommendation });
  } else if (pattern.action) {
    actions.push({ id: 'apply-suggested', label: pattern.action, risk: 'medium', fix: pattern.action });
  }
  if (pattern.cve) {
    actions.push({ id: 'cve-check', label: `Check ${pattern.cve}`, risk: 'low', cve: pattern.cve });
  }
  if (/amdgpu|drm/i.test(pattern.id || '')) {
    actions.push({ id: 'amdgpu-params', label: 'Review amdgpu kernel params', risk: 'medium' });
  }
  if (/nvidia|nouveau/i.test(pattern.id || '')) {
    actions.push({ id: 'nvidia-driver', label: 'Verify NVIDIA driver stack', risk: 'medium' });
  }
  return actions;
}

export { collectCrashSources } from './crash-sources.js';
