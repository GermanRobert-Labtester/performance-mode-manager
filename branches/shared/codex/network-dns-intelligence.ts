// DNS latency benchmarking extracted from network-diagnostics-intelligence.

interface DnsSample {
  readonly id?: string;
  readonly latencyMs: number | null;
  readonly ok?: boolean;
  readonly error?: string;
}

type CommandRunner = (binary: string, args: readonly string[]) => Promise<string | null>;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function percentile(values: readonly number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(p * sorted.length));
  return sorted[idx];
}

export function buildDnsLatencyHistogram(samples: readonly DnsSample[] = [], bucketMs = 50) {
  const buckets = new Map<number, number>();
  for (const s of samples) {
    if (typeof s.latencyMs !== 'number' || !Number.isFinite(s.latencyMs)) continue;
    const b = Math.floor(s.latencyMs / bucketMs) * bucketMs;
    buckets.set(b, (buckets.get(b) ?? 0) + 1);
  }
  const histogram = [...buckets.entries()]
    .map(([ms, count]) => ({ ms, count }))
    .sort((a, b) => a.ms - b.ms);
  const latencies = samples.map(s => s.latencyMs)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const p50 = percentile(latencies, 0.5);
  const p95 = percentile(latencies, 0.95);
  return { histogram, p50, p95, sampleCount: latencies.length };
}

export function diagnoseDnsLatency({ p50, p95, dotEnabled = false, upstreamSlowest = null }: {
  readonly p50: number | null;
  readonly p95: number | null;
  readonly dotEnabled?: boolean;
  readonly upstreamSlowest?: string | null;
}) {
  const hints: string[] = [];
  if (typeof p95 === 'number' && Number.isFinite(p95) && p95 > 500) hints.push('Very slow DNS — check upstream resolver health');
  if (dotEnabled && typeof p50 === 'number' && Number.isFinite(p50) && p50 > 80) hints.push('DNS-over-TLS adds measurable handshake overhead');
  if (upstreamSlowest) hints.push(`Slowest upstream: ${upstreamSlowest}`);
  return hints;
}

export async function benchmarkResolvectl({ exec = null }: { readonly exec?: CommandRunner | null } = {}) {
  if (!exec) return { available: false };
  const start = Date.now();
  try {
    await exec('resolvectl', ['query', 'example.com']);
    return { available: true, latencyMs: Date.now() - start, ok: true };
  } catch (error: unknown) {
    return { available: true, latencyMs: null, ok: false, error: errorMessage(error) };
  }
}

const DNS_TARGETS = [
  { id: 'system', args: ['+time=2', '+tries=1', 'example.com'] },
  { id: 'cloudflare', args: ['-4', '+time=2', '+tries=1', '@1.1.1.1', 'example.com'] },
  { id: 'google', args: ['-4', '+time=2', '+tries=1', '@8.8.8.8', 'example.com'] },
  { id: 'quad9', args: ['-4', '+time=2', '+tries=1', '@9.9.9.9', 'example.com'] },
] as const;

async function probeDnsTarget(
  exec: CommandRunner | null,
  t: { readonly id: string; readonly args: readonly string[] },
): Promise<DnsSample> {
  const start = Date.now();
  try {
    if (exec) await exec('dig', t.args);
    return { id: t.id, latencyMs: Date.now() - start, ok: true };
  } catch (error: unknown) {
    return { id: t.id, latencyMs: null, ok: false, error: errorMessage(error) };
  }
}

function recommendResolverSwitch(ok: Array<DnsSample & { latencyMs: number }>): string[] {
  const recommendations: string[] = [];
  const system = ok.find(r => r.id === 'system');
  if (!system || ok.length <= 1) return recommendations;
  const best = ok.reduce((a, b) => (a.latencyMs < b.latencyMs ? a : b));
  if (best.id !== 'system' && system.latencyMs - best.latencyMs > 15) {
    recommendations.push(`System resolver slower than ${best.id} by ~${system.latencyMs - best.latencyMs}ms`);
  }
  return recommendations;
}

async function probeDotComparison(exec: CommandRunner): Promise<{
  available: boolean;
  plainMs?: number;
  dotMs?: number;
  deltaMs?: number;
  slowHint?: string;
}> {
  try {
    const plainStart = Date.now();
    await exec('dig', ['+time=2', 'example.com']);
    const plainMs = Date.now() - plainStart;
    const dotStart = Date.now();
    await exec('kdig', ['+tls', '@1.1.1.1', 'example.com']);
    const dotMs = Date.now() - dotStart;
    const deltaMs = dotMs - plainMs;
    return {
      available: true,
      plainMs,
      dotMs,
      deltaMs,
      ...(deltaMs > 30 ? { slowHint: 'DNS-over-TLS adds measurable latency on this path' } : {}),
    };
  } catch {
    return { available: false };
  }
}

export async function compareDnsLatency({ exec = null }: { readonly exec?: CommandRunner | null } = {}) {
  const results: DnsSample[] = [];
  for (const t of DNS_TARGETS) {
    results.push(await probeDnsTarget(exec, t));
  }
  const ok = results.filter((row): row is DnsSample & { latencyMs: number } =>
    row.ok === true && typeof row.latencyMs === 'number');
  const recommendations = recommendResolverSwitch(ok);

  let dotComparison: {
    available: boolean;
    plainMs?: number;
    dotMs?: number;
    deltaMs?: number;
  } = { available: false };
  if (exec) {
    const dot = await probeDotComparison(exec);
    const { slowHint, ...rest } = dot;
    dotComparison = rest;
    if (slowHint) recommendations.push(slowHint);
  }

  const resolvectl = await benchmarkResolvectl({ exec });
  if (resolvectl.ok && typeof resolvectl.latencyMs === 'number' && Number.isFinite(resolvectl.latencyMs)) {
    results.push({ id: 'resolvectl', latencyMs: resolvectl.latencyMs, ok: true });
  }
  const hist = buildDnsLatencyHistogram(results.filter(r => r.ok));
  return { results, dotComparison, resolvectl, recommendations, histogram: hist, hints: diagnoseDnsLatency(hist) };
}
