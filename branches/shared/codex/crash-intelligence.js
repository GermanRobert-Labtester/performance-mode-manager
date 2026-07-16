// Crash report aggregator + kernel oops pattern matcher.

import fs from 'fs';
import path from 'path';
import os from 'os';

import { matchKernelOops, hashOopsSignature } from './oops-pattern-database.js';

export { matchKernelOops, hashOopsSignature };

function readBounded(filePath, maxBytes) {
  try {
    return fs.readFileSync(filePath, 'utf8').slice(0, maxBytes);
  } catch {
    return null;
  }
}

function readCrashSpoolFile(fullPath, maxBytes) {
  const resolved = path.resolve(fullPath);
  if (!resolved.startsWith('/var/spool/abrt/') && !resolved.startsWith('/var/crash/')) return null;
  return readBounded(resolved, maxBytes);
}

export function parseCoredumpctlList(text) {
  const rows = [];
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

export function parseCrashJournal(text) {
  const events = [];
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

export function extractJournalLineTimestamp(line) {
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

export function parseCrashTimestamp(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const text = String(raw).trim();
  if (!text) return null;
  const fromJournal = extractJournalLineTimestamp(text);
  if (fromJournal != null) return fromJournal;
  const direct = Date.parse(text);
  if (Number.isFinite(direct)) return direct;
  const coredump = /^(\w{3}\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/.exec(text);
  if (coredump) {
    const ts = Date.parse(coredump[1].replace(/^(\w{3})\s+/, ''));
    if (Number.isFinite(ts)) return ts;
  }
  return null;
}

function normalizeTimelineTimestamp(value) {
  const parsed = parseCrashTimestamp(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function unifyCrashTimeline(sources = []) {
  const seen = new Set();
  return sources
    .flat()
    .map(item => ({
      ...item,
      timestamp: normalizeTimelineTimestamp(item.timestamp),
    }))
    .filter(item => {
      const key = `${item.source ?? ''}|${item.signature ?? item.summary ?? ''}|${item.timestamp ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

export function extractOopsFrames(text) {
  const frames = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*\[\s*[\d.]+\]\s+(\w+)/.exec(line)
      ?? /^\s*(\w+)\+0x/.exec(line)
      ?? /\b(\w+)\+0x[0-9a-f]+\//i.exec(line);
    if (m) frames.push(m[1]);
  }
  return frames.slice(0, 5);
}

function parseJournalOops(text, kernelVersion) {
  const entries = [];
  const blocks = text.split(/\n(?=\w{3} \d{1,2} \d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}T)/);
  for (const block of blocks) {
    if (!/Call Trace|Oops|BUG:|Unable to handle|general protection fault/i.test(block)) continue;
    const frames = extractOopsFrames(block);
    const match = matchKernelOops(frames, kernelVersion);
    const firstLine = block.split('\n').find(l => l.trim()) || '';
    entries.push({
      source: 'journal',
      timestamp: extractJournalLineTimestamp(firstLine) ?? null,
      summary: firstLine.slice(0, 120),
      match,
      signature: hashOopsSignature(frames),
      raw: block.slice(0, 4000),
    });
  }
  return entries;
}

function parseAbrtDir(dir) {
  const entries = [];
  if (!fs.existsSync(dir)) return entries;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return entries;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (!fs.statSync(full).isDirectory()) continue;
    const report = readCrashSpoolFile(path.join(full, 'report.txt'), 65536);
    const reason = readCrashSpoolFile(path.join(full, 'reason'), 256)?.trim();
    const time = readCrashSpoolFile(path.join(full, 'time'), 64)?.trim();
    const frames = report ? extractOopsFrames(report) : [];
    entries.push({
      source: 'abrt',
      id: name,
      timestamp: time || null,
      summary: reason || name,
      match: frames.length ? matchKernelOops(frames, os.release()) : null,
      signature: frames.length ? hashOopsSignature(frames) : name,
      raw: (report || reason || '').slice(0, 2000),
    });
  }
  return entries;
}

function parseVarCrash(dir) {
  const entries = [];
  if (!fs.existsSync(dir)) return entries;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return entries;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (!fs.statSync(full).isFile()) continue;
    const raw = readCrashSpoolFile(full, 65536);
    const frames = raw ? extractOopsFrames(raw) : [];
    entries.push({
      source: 'var-crash',
      id: name,
      timestamp: null,
      summary: name,
      match: frames.length ? matchKernelOops(frames, os.release()) : null,
      signature: frames.length ? hashOopsSignature(frames) : name,
      raw: (raw || '').slice(0, 2000),
    });
  }
  return entries;
}

function parseDmesgOops(text, kernelVersion) {
  const entries = [];
  const parts = text.split(/\n(?=\[\s*\d+\.\d+\])/);
  for (const part of parts) {
    if (!/Oops|BUG:|Call Trace|Unable to handle/i.test(part)) continue;
    const frames = extractOopsFrames(part);
    entries.push({
      source: 'dmesg',
      timestamp: null,
      summary: part.split('\n')[0]?.slice(0, 120) || 'dmesg oops',
      match: matchKernelOops(frames, kernelVersion),
      signature: hashOopsSignature(frames),
      raw: part.slice(0, 4000),
    });
  }
  return entries;
}

export function buildCrashActions(entry) {
  const actions = [];
  const m = entry.match;
  if (!m?.matched) {
    actions.push({ id: 'view-raw', label: 'View raw trace', risk: 'low' });
    return actions;
  }
  const pattern = m.pattern ?? m;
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

export async function collectCrashSources({ journalLines = 800, cmd = null, kernelVersion = os.release() } = {}) {
  const sources = { journal: [], critJournal: [], abrt: [], varCrash: [], dmesg: [], coredumpctl: [] };

  if (cmd) {
    try {
      const stdout = await cmd('journalctl', ['-k', '-p', 'err', '--no-pager', '-n', String(journalLines)]);
      sources.journal = parseJournalOops(stdout ?? '', kernelVersion);
    } catch { /* optional */ }

    try {
      const stdout = await cmd('journalctl', ['-p', 'crit', '--no-pager', '-n', '120', '--output=short-iso']);
      sources.critJournal = parseCrashJournal(stdout ?? '').map((e, i) => ({
        ...e,
        timestamp: extractJournalLineTimestamp(e.raw) ?? Date.now() - i * 1000,
        summary: e.comm ? `${e.comm} ${e.signal ?? 'crash'}` : e.raw?.slice(0, 80),
        signature: `${e.comm ?? 'unknown'}:${e.signal ?? 'crit'}`,
      }));
    } catch { /* optional */ }

    try {
      const stdout = await cmd('coredumpctl', ['list', '--no-pager']);
      sources.coredumpctl = parseCoredumpctlList(stdout ?? '').map(row => ({
        ...row,
        timestamp: parseCrashTimestamp(row.time),
        summary: `${row.comm} ${row.signal}`,
        signature: `coredump:${row.comm}:${row.signal}`,
      }));
    } catch { /* optional */ }

    try {
      const stdout = await cmd('dmesg', ['-T']);
      sources.dmesg = parseDmesgOops(stdout ?? '', kernelVersion);
    } catch {
      try {
        const stdout = await cmd('dmesg', []);
        sources.dmesg = parseDmesgOops(stdout ?? '', kernelVersion);
      } catch { /* optional */ }
    }
  }

  sources.abrt = parseAbrtDir('/var/spool/abrt');
  sources.varCrash = parseVarCrash('/var/crash');

  const all = [...sources.journal, ...sources.critJournal, ...sources.abrt, ...sources.varCrash, ...sources.dmesg];
  const bySignature = new Map();
  for (const e of all) {
    const sig = e.signature || e.summary;
    if (!bySignature.has(sig)) bySignature.set(sig, { ...e, count: 1, actions: buildCrashActions(e) });
    else bySignature.get(sig).count += 1;
  }

  const entries = [...bySignature.values()].sort((a, b) => (b.count || 1) - (a.count || 1));
  const topMatch = entries.find(e => e.match?.matched)?.match ?? null;

  return {
    sources,
    entries,
    totalRaw: all.length,
    oopsMatch: topMatch,
    timeline: unifyCrashTimeline([
      entries,
      sources.coredumpctl.map(c => ({ ...c, source: 'coredumpctl' })),
    ]).slice(0, 30),
  };
}