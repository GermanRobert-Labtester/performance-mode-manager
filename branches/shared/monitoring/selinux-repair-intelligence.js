// SELinux denial parsing, context mismatch detection, and safe-fix ranking.
// Prefers restorecon → setsebool → fcontext before audit2allow/custom modules.

export function parseAvcDenialLine(line) {
  const text = String(line ?? '');
  if (!/avc:\s+denied/i.test(text) && !/type=AVC\b/.test(text)) return null;
  const pid = Number.parseInt(/\bpid=(\d+)/.exec(text)?.[1] ?? '', 10);
  const comm = /comm="([^"]*)"/.exec(text)?.[1] ?? null;
  const scontext = /\bscontext=([^\s]+)/.exec(text)?.[1] ?? null;
  const tcontext = /\btcontext=([^\s]+)/.exec(text)?.[1] ?? null;
  const perms = /\bperm=([^\s]+)/.exec(text)?.[1] ?? null;
  if (!comm && !scontext) return null;
  return {
    pid: Number.isFinite(pid) ? pid : null,
    comm,
    scontext,
    tcontext,
    perm: perms,
    raw: text.trim(),
  };
}

export function buildDenialTimeline(lines = [], windowMinutes = 60) {
  const denials = [];
  for (const line of lines) {
    const row = parseAvcDenialLine(line);
    if (row) denials.push(row);
  }
  const byComm = new Map();
  for (const d of denials) {
    const key = d.comm || 'unknown';
    byComm.set(key, (byComm.get(key) ?? 0) + 1);
  }
  const topOffenders = [...byComm.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([comm, count]) => ({ comm, count }));
  return {
    total: denials.length,
    perHour: windowMinutes > 0 ? (denials.length / windowMinutes) * 60 : denials.length,
    recent: denials.slice(-20),
    topOffenders,
  };
}

export function detectContextMismatches({ denials = [], fileContexts = [] } = {}) {
  const mismatches = [];
  const seen = new Set();
  for (const d of denials) {
    if (!d.tcontext || !/file|dir/.test(d.tcontext)) continue;
    const key = `${d.comm}:${d.tcontext}`;
    if (seen.has(key)) continue;
    seen.add(key);
    mismatches.push({
      comm: d.comm,
      expectedContext: d.tcontext,
      fixType: 'restorecon',
      command: `restorecon -Rv <path>`,
      confidence: 0.75,
      sideEffects: ['May relabel files under the affected path'],
    });
  }
  for (const fc of fileContexts) {
    if (fc.mismatch) {
      mismatches.push({
        path: fc.path,
        current: fc.current,
        expected: fc.expected,
        fixType: 'restorecon',
        command: `restorecon -v ${fc.path}`,
        confidence: 0.85,
        sideEffects: ['Relabels file to policy-defined context'],
      });
    }
  }
  return mismatches.slice(0, 15);
}

export function rankSelinuxFixes({ denials = [], mismatches = [] } = {}) {
  const fixes = [];
  const boolHints = new Map();
  for (const line of denials.map(d => d.raw ?? '')) {
    const hint = /denied\s+\{[^}]+\}.*?\bperm=(\w+).*?scontext=.*?:([^:]+)_t\b.*?tcontext=.*?:([^:]+)_t/.exec(line);
    if (hint) {
      const key = `${hint[2]}_${hint[3]}`;
      boolHints.set(key, (boolHints.get(key) ?? 0) + 1);
    }
  }
  for (const [key, count] of boolHints) {
    if (count >= 2) {
      fixes.push({
        id: `bool-${key}`,
        type: 'setsebool',
        title: `Review boolean for ${key} denials`,
        command: 'semanage boolean -l | grep -i <domain>',
        confidence: 0.7,
        priority: 2,
        sideEffects: ['May broaden domain permissions — prefer targeted booleans'],
      });
    }
  }
  for (const m of mismatches) {
    fixes.push({
      id: `restorecon-${m.comm ?? m.path ?? 'ctx'}`,
      type: 'restorecon',
      title: m.path ? `Relabel ${m.path}` : `Relabel files for ${m.comm}`,
      command: m.command,
      confidence: m.confidence ?? 0.8,
      priority: 1,
      sideEffects: m.sideEffects ?? [],
    });
  }
  if (denials.length >= 10) {
    fixes.push({
      id: 'audit2allow-review',
      type: 'audit2allow',
      title: 'Generate custom module (last resort)',
      command: 'ausearch -m avc -ts recent | audit2allow -M localfix',
      confidence: 0.55,
      priority: 4,
      sideEffects: ['Custom policy may be overly permissive — review before loading'],
    });
  }
  return fixes.sort((a, b) => a.priority - b.priority || b.confidence - a.confidence);
}

export function classifySelinuxHealth({ enforcing, timeline, mismatches = [] }) {
  if (enforcing === 'disabled' || enforcing === 'permissive') {
    return { level: 'info', summary: 'SELinux not enforcing' };
  }
  const rate = timeline?.perHour ?? 0;
  if (rate >= 60 || mismatches.length >= 5) {
    return { level: 'warning', summary: 'High denial rate or context mismatches' };
  }
  if (rate >= 15) return { level: 'info', summary: 'Moderate SELinux denials' };
  return { level: 'ok', summary: 'SELinux denials within normal range' };
}