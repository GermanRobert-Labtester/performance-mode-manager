// System change regression detector — degraded performance after updates.

export function parsePackageEvent(line) {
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
} = {}) {
  const now = Date.now();
  const recentPkgs = packageEvents.filter(e => e?.timestamp >= now - windowMs);
  const recentBench = benchmarkSessions.filter(s => s.endedAt >= now - windowMs);
  const regressions = recentBench.filter(s => s.comparison && s.comparison.improved === false && (s.comparison.deltaPct ?? 0) < -5);
  const suspects = [];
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