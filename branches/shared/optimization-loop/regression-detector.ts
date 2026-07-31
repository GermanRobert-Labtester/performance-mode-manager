// System change regression detector — degraded performance after updates.

export interface PackageEvent {
  readonly kind?: 'upgraded' | 'installed' | 'removed';
  readonly package: string;
  readonly raw?: string;
  readonly timestamp?: number;
}

export interface RegressionHistoryEntry {
  readonly id?: string;
  readonly timestamp: number;
}

export interface RegressionBenchmarkSession {
  readonly id: string;
  readonly endedAt: number;
  readonly comparison?: {
    readonly improved?: boolean;
    readonly deltaPct?: number | null;
  } | null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parsePackageEvent(line: unknown): PackageEvent | null {
  const text = String(line ?? '').trim();
  if (!text) return null;
  const upgraded = / upgraded (.+)$/.exec(text);
  const installed = / installed (.+)$/.exec(text);
  const removed = / removed (.+)$/.exec(text);
  const payload = upgraded?.[1] ?? installed?.[1] ?? removed?.[1] ?? null;
  if (!payload) return null;
  const name = payload.split(':')[0]?.trim();
  return {
    kind: upgraded ? 'upgraded' : installed ? 'installed' : 'removed',
    package: name,
    raw: text,
  };
}

export function correlateRegression({
  history = [],
  packageEvents = [],
  benchmarkSessions = [],
  windowMs = 7 * 24 * 60 * 60 * 1000,
}: {
  readonly history?: readonly RegressionHistoryEntry[];
  readonly packageEvents?: readonly PackageEvent[];
  readonly benchmarkSessions?: readonly RegressionBenchmarkSession[];
  readonly windowMs?: number;
} = {}) {
  const now = Date.now();
  const recentPkgs = packageEvents.filter(e => finite(e.timestamp) && e.timestamp >= now - windowMs);
  const recentBench = benchmarkSessions.filter(s => s.endedAt >= now - windowMs);
  const regressions = recentBench.filter(s => s.comparison && s.comparison.improved === false && (s.comparison.deltaPct ?? 0) < -5);
  const suspects: Array<{
    sessionId: string;
    deltaPct: number | null;
    packages: string[];
    actions: RegressionHistoryEntry[];
  }> = [];
  for (const reg of regressions) {
    const nearby = recentPkgs.filter(p => Math.abs((p.timestamp ?? 0) - (reg.endedAt ?? 0)) < 48 * 60 * 60 * 1000);
    suspects.push({
      sessionId: reg.id,
      deltaPct: reg.comparison?.deltaPct ?? null,
      packages: nearby.map(p => p.package),
      actions: history.filter(h => h.timestamp <= reg.endedAt).slice(0, 5),
    });
  }
  return {
    regressions: regressions.length,
    suspects,
    packageEvents: recentPkgs.length,
    recommendation: suspects.length
      ? 'Run regression bisect on reversible actions near the package update window.'
      : 'No benchmark regressions detected in the observation window.',
  };
}
