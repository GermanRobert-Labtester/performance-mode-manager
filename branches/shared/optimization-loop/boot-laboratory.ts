// Boot performance laboratory — critical chain, service delays, boot regressions.

export interface BootSummary {
  readonly totalSec: number | null;
  readonly kernelSec: number | null;
  readonly userspaceSec: number | null;
}

export interface BootBlameRow { readonly delaySec: number; readonly unit: string }

export function parseSystemdAnalyze(text: unknown): BootSummary {
  const src = String(text ?? '');
  const totalEq = /= ([\d.]+)s/.exec(src);
  const totalFinished = /Startup finished in ([\d.]+)s/.exec(src);
  const kernel = /(?:kernel\)|Kernel took )([\d.]+)s/.exec(src);
  const userspace = /(?:userspace\)|Userspace took )([\d.]+)s/.exec(src);
  const totalSec = totalEq?.[1] ?? totalFinished?.[1] ?? null;
  return {
    totalSec: totalSec != null ? Number(totalSec) : null,
    kernelSec: kernel ? Number(kernel[1]) : null,
    userspaceSec: userspace ? Number(userspace[1]) : null,
  };
}

export function parseBlameLines(text: unknown, { limit = 10 }: { readonly limit?: number } = {}): BootBlameRow[] {
  const rows: BootBlameRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*([\d.]+)s\s+(.+)$/.exec(line);
    if (!m) continue;
    rows.push({ delaySec: Number(m[1]), unit: m[2].trim() });
    if (rows.length >= limit) break;
  }
  return rows;
}

export function analyseBootPerformance({
  analyzeText = '',
  blameText = '',
  baselineMs = null,
}: {
  readonly analyzeText?: unknown;
  readonly blameText?: unknown;
  readonly baselineMs?: number | null;
} = {}) {
  const summary = parseSystemdAnalyze(analyzeText);
  const blame = parseBlameLines(blameText);
  const totalMs = summary.totalSec != null ? Math.round(summary.totalSec * 1000) : null;
  const regression = (baselineMs != null && totalMs != null)
    ? { deltaMs: totalMs - baselineMs, regressed: totalMs - baselineMs > 500 }
    : null;
  return {
    summary,
    totalMs,
    slowestUnits: blame,
    regression,
    recommendations: blame.slice(0, 3).map(row => ({
      unit: row.unit,
      message: `${row.unit} added ${row.delaySec}s — inspect mask/timer/disable options.`,
    })),
  };
}
