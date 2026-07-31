// Render helpers for Memory screen.
type Theme = { bold: string; dim: string; reset: string; warning: string; danger: string };

function bandColor(band: string | undefined, theme: Theme): string {
  if (band === 'critical' || band === 'elevated') return theme.danger;
  if (band === 'protected' || band === 'immune') return theme.reset;
  return theme.warning;
}

function printOomCandidates(theme: Theme, mem: Record<string, unknown> | null): void {
  const { bold, dim, reset } = theme;
  const dashboard = mem?.oomDashboard as { topKillCandidates?: Array<{
    band?: string; oomScore?: number; comm?: string; pid?: number; rssMb?: number; bandLabel?: string;
  }> } | undefined;

  if (dashboard?.topKillCandidates?.length) {
    console.log(`${bold}OOM kill candidates${reset}`);
    for (const row of dashboard.topKillCandidates.slice(0, 10)) {
      const mark = bandColor(row.band, theme);
      console.log(`  ${mark}score ${row.oomScore} · ${row.comm} pid ${row.pid} · ${row.rssMb ?? '—'} MB · ${row.bandLabel ?? row.band}${reset}`);
    }
  } else {
    console.log(`${dim}No OOM candidates in the current process sample.${reset}`);
  }
}

function printOomTimeline(theme: Theme, mem: Record<string, unknown> | null): void {
  const { bold, reset } = theme;
  const timeline = mem?.oomTimeline as {
    total?: number; victims?: Array<{ comm?: string; pid?: number; anonRssKb?: number }>;
  } | undefined;
  if (!timeline?.total) return;
  console.log(`\n${bold}OOM timeline${reset} (${timeline.total} event(s))`);
  for (const v of (timeline.victims ?? []).slice(0, 5)) {
    console.log(`  ${v.comm ?? '?'} pid ${v.pid ?? '—'}${v.anonRssKb ? ` · ${Math.round(v.anonRssKb / 1024)} MB` : ''}`);
  }
}

function printMemoryTuning(theme: Theme, mem: Record<string, unknown> | null): void {
  const { bold, dim, reset } = theme;
  const swappiness = mem?.swappiness as { current?: number; recommended?: number; workload?: string } | undefined;
  if (!swappiness) return;
  console.log(`\n${bold}Tuning${reset}`);
  console.log(`  swappiness: ${swappiness.current ?? '—'} → ${swappiness.recommended ?? '—'} (${swappiness.workload ?? ''})`);
  const minFree = mem?.minFree as { current?: number; recommended?: number } | undefined;
  if (minFree) console.log(`  min_free_kbytes: ${minFree.current ?? '—'} (rec ${minFree.recommended ?? '—'})`);
  const thp = mem?.thp as { hint?: string } | undefined;
  if (thp?.hint) console.log(`  THP: ${dim}${thp.hint}${reset}`);
}

export function printMemoryPanels(theme: Theme, mem: Record<string, unknown> | null): void {
  printOomCandidates(theme, mem);
  printOomTimeline(theme, mem);
  printMemoryTuning(theme, mem);
}

export { handleMemoryAction } from './memory-actions.js';
