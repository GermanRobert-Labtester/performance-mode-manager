// Storage fabrics: NVMe-oF, iSCSI, multipath — features 65–74.
// Pure + shared decls (async collectors live in storage-fabrics-intelligence.ts).

function isMultipathDeviceLine(line: string): boolean {
  const t = line.trim();
  return /^[a-f0-9]{33,}|^\S+\s+\(\S+\)\s+dm-/i.test(t) || /^\S+\s+dm-\d+/i.test(t);
}

function isPathGroupLine(line: string): boolean {
  return /policy|prio=/i.test(line) || (/^\s*[-|\\]/.test(line) && /status=/i.test(line));
}

function isPathLine(line: string): boolean {
  return /\d+:\d+:\d+:\d+/.test(line) || /active|faulty|ready|ghost/i.test(line);
}

function extractPathState(line: string): string | null {
  return /active|faulty|failed|ready|ghost|offline/i.exec(line)?.[0] ?? null;
}

export function parseMultipathLl(text = '') {
  interface MultipathPath { readonly line: string; readonly state: string | null }
  interface PathGroup { readonly raw: string; readonly paths: MultipathPath[] }
  interface MultipathDevice { readonly raw: string; readonly pathGroups: PathGroup[]; readonly wwid: string }
  const devices: MultipathDevice[] = [];
  let cur: MultipathDevice | null = null;
  let group: PathGroup | null = null;
  for (const line of String(text).split('\n')) {
    if (isMultipathDeviceLine(line)) {
      cur = { raw: line.trim(), pathGroups: [], wwid: line.trim().split(/\s+/)[0] };
      devices.push(cur);
      group = null;
      continue;
    }
    if (!cur) continue;
    if (isPathGroupLine(line)) {
      group = { raw: line.trim(), paths: [] };
      cur.pathGroups.push(group);
      continue;
    }
    if (isPathLine(line)) {
      const path = { line: line.trim(), state: extractPathState(line) };
      if (group) group.paths.push(path);
      else cur.pathGroups.push({ paths: [path], raw: line.trim() });
    }
  }
  return devices;
}

export function parseNvmeList(text = '') {
  const rows = [];
  for (const line of String(text).split('\n').slice(1)) {
    const cols = line.trim().split(/\s{2,}|\t+/).filter(Boolean);
    if (cols.length < 2) continue;
    rows.push({
      node: cols[0],
      sn: cols[1] ?? null,
      model: cols[2] ?? null,
      namespace: cols[cols.length - 1] ?? null,
      raw: line.trim(),
    });
  }
  return rows;
}

export function parseIscsiSessions(text = '') {
  const sessions = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    const m = /tcp:\s*\[(\d+)\]\s+(\S+),(\d+)\s+(\S+)/i.exec(line)
      ?? /(\S+)\s+(\S+)/.exec(line.trim());
    if (m) {
      sessions.push({
        raw: line.trim(),
        sid: m[1] ?? null,
        target: m[2] ?? m[1] ?? null,
        portal: m[3] ? `${m[2]}:${m[3]}` : null,
        iface: m[4] ?? null,
      });
    }
  }
  return sessions;
}

export function suggestPathSelector(pathStats: ReadonlyArray<{ readonly io?: unknown; readonly load?: unknown }> = []) {
  if (!pathStats.length) return { selector: 'service-time 0', reason: 'default balanced choice' };
  const loads = pathStats.map(p => Number(p.io ?? p.load ?? 0));
  const max = Math.max(...loads, 0);
  const min = Math.min(...loads, 0);
  const skew = max > 0 ? (max - min) / max : 0;
  if (skew > 0.4) {
    return { selector: 'queue-length 0', reason: `Uneven load skew=${skew.toFixed(2)}; prefer queue-length or service-time` };
  }
  return { selector: 'round-robin 0', reason: 'Load relatively even' };
}

export function generateMultipathConfSkeleton(vendor = 'generic') {
  return {
    vendor,
    conf: `defaults {
    user_friendly_names yes
    find_multipaths yes
    path_grouping_policy group_by_prio
    path_selector "service-time 0"
    failback immediate
    no_path_retry queue
}
# devices { device { vendor "${vendor}" product ".*" ... } }
`,
  };
}
