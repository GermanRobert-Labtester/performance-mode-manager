// etckeeper integration + sysctl baseline drift detection.

export function parseEtckeeperLog(text, sinceIso = null) {
  const entries = [];
  const since = sinceIso ? Date.parse(sinceIso) : 0;
  for (const line of String(text ?? '').split('\n')) {
    const m = /^commit\s+([a-f0-9]+)\s+(.+)$/.exec(line.trim());
    if (!m) continue;
    const tsMatch = /(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/.exec(m[2]);
    const ts = tsMatch ? Date.parse(tsMatch[1].replace(' ', 'T')) : Date.now();
    if (since && ts < since) continue;
    entries.push({
      hash: m[1],
      message: m[2].trim(),
      timestamp: ts,
    });
  }
  return entries.sort((a, b) => b.timestamp - a.timestamp);
}

export function parseGitDiffStat(text) {
  const files = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*([\w./-]+)\s+\|\s*(\d+)\s*([+-]+)?/.exec(line);
    if (m) files.push({ path: m[1], changes: Number.parseInt(m[2], 10), marker: m[3] ?? '' });
  }
  return files;
}

export function buildDriftTimeline(commits = [], diffByHash = {}) {
  return commits.map(commit => ({
    ...commit,
    files: diffByHash[commit.hash] ?? [],
    fileCount: (diffByHash[commit.hash] ?? []).length,
  }));
}

/** Parse `git status --porcelain` from the etckeeper repo root. */
export function parseEtckeeperStatus(text) {
  const modified = [];
  const untracked = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trimEnd();
    if (!trimmed) continue;
    const code = trimmed.slice(0, 2);
    const filePath = trimmed.slice(3).trim();
    if (!filePath) continue;
    if (code === '??') untracked.push(filePath);
    else modified.push({ path: filePath, status: code.trim() || code[0] });
  }
  return {
    modified,
    untracked,
    total: modified.length + untracked.length,
    hasUncommitted: modified.length + untracked.length > 0,
  };
}

export function parseSysctlOutput(text) {
  const values = {};
  for (const line of String(text ?? '').split('\n')) {
    const idx = line.indexOf('=');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    values[key] = value;
  }
  return values;
}

export function diffSysctlBaseline(baseline = {}, current = {}, knownChanges = new Set(), provenance = {}) {
  const changed = [];
  const keys = new Set([...Object.keys(baseline), ...Object.keys(current)]);
  for (const key of keys) {
    const before = baseline[key];
    const after = current[key];
    if (before === after) continue;
    changed.push({
      key,
      before: before ?? null,
      after: after ?? null,
      expected: knownChanges.has(key),
      unexpected: !knownChanges.has(key),
      source: provenance[key] ?? null,
    });
  }
  return changed.sort((a, b) => Number(b.unexpected) - Number(a.unexpected));
}

/** Build key → source file map from parsed sysctl file entries (last writer wins). */
export function buildSysctlProvenanceMap(fileEntries = []) {
  const map = {};
  for (const row of fileEntries) {
    if (row?.key && row?.source) map[row.key] = row.source;
  }
  return map;
}

export function classifySysctlDrift(changed = []) {
  const unexpected = changed.filter(c => c.unexpected);
  let level = 'ok';
  if (unexpected.length >= 5) level = 'warning';
  if (unexpected.length >= 15) level = 'critical';
  return { level, unexpectedCount: unexpected.length, changedCount: changed.length };
}