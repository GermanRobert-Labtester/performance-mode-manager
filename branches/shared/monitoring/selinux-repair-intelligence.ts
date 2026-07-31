// SELinux denial parsing, context mismatch detection, and safe-fix ranking.
// Prefers restorecon → setsebool → fcontext before audit2allow/custom modules.

export interface SelinuxDenial {
  pid: number | null;
  comm: string | null;
  scontext: string | null;
  tcontext: string | null;
  tclass: string | null;
  perm: string | null;
  raw: string;
}

export function parseAvcDenialLine(line: unknown): SelinuxDenial | null {
  const text = String(line ?? '');
  if (!/avc:\s+denied/i.test(text) && !/type=AVC\b/.test(text)) return null;
  const pid = Number.parseInt(/\bpid=(\d+)/.exec(text)?.[1] ?? '', 10);
  const comm = /comm="([^"]*)"/.exec(text)?.[1] ?? null;
  const scontext = /\bscontext=([^\s]+)/.exec(text)?.[1] ?? null;
  const tcontext = /\btcontext=([^\s]+)/.exec(text)?.[1] ?? null;
  const tclass = /\btclass=([^\s]+)/.exec(text)?.[1] ?? null;
  const perms = /\bperm=([^\s]+)/.exec(text)?.[1]
    ?? /avc:\s+denied\s+\{\s*([^}]+?)\s*\}/i.exec(text)?.[1]?.trim()
    ?? null;
  if (!comm && !scontext) return null;
  return {
    pid: Number.isFinite(pid) ? pid : null,
    comm,
    scontext,
    tcontext,
    tclass,
    perm: perms,
    raw: text.trim(),
  };
}

export interface SelinuxDenialTimeline {
  total: number;
  perHour: number;
  recent: SelinuxDenial[];
  topOffenders: Array<{ comm: string; count: number }>;
}

export function buildDenialTimeline(
  lines: readonly unknown[] = [],
  windowMinutes: number = 60,
): SelinuxDenialTimeline {
  const denials: SelinuxDenial[] = [];
  for (const line of lines) {
    const row = parseAvcDenialLine(line);
    if (row) denials.push(row);
  }
  const byComm = new Map<string, number>();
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

export interface SelinuxFileContext {
  mismatch?: boolean;
  path?: unknown;
  current?: unknown;
  expected?: unknown;
}

export interface SelinuxContextMismatch {
  comm?: string | null;
  path?: string;
  current?: string | null;
  expected?: string | null;
  expectedContext?: string;
  fixType: 'restorecon';
  command: string;
  confidence: number;
  sideEffects: string[];
}

function isFileTargetDenial(d: SelinuxDenial): boolean {
  if (!d.tcontext) return false;
  const classOk = /^(?:file|dir|lnk_file)$/.test(d.tclass ?? '');
  const contextOk = /file|dir/.test(d.tcontext);
  return classOk || contextOk;
}

function mismatchFromDenial(d: SelinuxDenial): SelinuxContextMismatch {
  return {
    comm: d.comm,
    expectedContext: d.tcontext ?? undefined,
    fixType: 'restorecon',
    command: `restorecon -Rv <path>`,
    confidence: 0.75,
    sideEffects: ['May relabel files under the affected path'],
  };
}

function safeFilePath(path: unknown): string | null {
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  if (/[\0\r\n]/.test(path)) return null;
  return path;
}

function mismatchFromFileContext(fc: SelinuxFileContext): SelinuxContextMismatch | null {
  const filePath = safeFilePath(fc.path);
  if (!fc.mismatch || !filePath) return null;
  return {
    path: filePath,
    current: typeof fc.current === 'string' ? fc.current : null,
    expected: typeof fc.expected === 'string' ? fc.expected : null,
    fixType: 'restorecon',
    command: `restorecon -v ${filePath}`,
    confidence: 0.85,
    sideEffects: ['Relabels file to policy-defined context'],
  };
}

export function detectContextMismatches({
  denials = [],
  fileContexts = [],
}: {
  denials?: readonly SelinuxDenial[];
  fileContexts?: readonly SelinuxFileContext[];
} = {}): SelinuxContextMismatch[] {
  const mismatches: SelinuxContextMismatch[] = [];
  const seen = new Set<string>();
  for (const d of denials) {
    if (!isFileTargetDenial(d)) continue;
    const key = `${d.comm}:${d.tcontext}`;
    if (seen.has(key)) continue;
    seen.add(key);
    mismatches.push(mismatchFromDenial(d));
  }
  for (const fc of fileContexts) {
    const mismatch = mismatchFromFileContext(fc);
    if (mismatch) mismatches.push(mismatch);
  }
  return mismatches.slice(0, 15);
}

export type SelinuxFixType = 'setsebool' | 'restorecon' | 'audit2allow';

export interface SelinuxFix {
  id: string;
  type: SelinuxFixType;
  title: string;
  command: string;
  confidence: number;
  priority: number;
  sideEffects: string[];
}

function identifier(value: unknown): string {
  const normalized = String(value ?? 'ctx').replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 80);
  return normalized || 'ctx';
}

export function rankSelinuxFixes({
  denials = [],
  mismatches = [],
}: {
  denials?: readonly SelinuxDenial[];
  mismatches?: readonly SelinuxContextMismatch[];
} = {}): SelinuxFix[] {
  const fixes: SelinuxFix[] = [];
  const boolHints = new Map<string, number>();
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
      id: `restorecon-${identifier(m.comm ?? m.path)}`,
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

export function classifySelinuxHealth({
  enforcing,
  timeline,
  mismatches = [],
}: {
  enforcing: string | null;
  timeline?: SelinuxDenialTimeline | null;
  mismatches?: readonly SelinuxContextMismatch[];
}) {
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
