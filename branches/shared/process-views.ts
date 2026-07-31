// The four ways the System Monitor can rank processes, shared by the TUI and
// the GUI. This module is pure data shaping — no rendering, no ANSI, no DOM —
// so both front-ends rank identically and only the presentation differs.
//
// systemController.readTopProcesses() returns an unsorted union of candidates
// rather than a pre-ranked list, which is what lets a user flip between these
// views instantly without refetching.

import { topK } from './perf/algo.js';

export const PROCESS_VIEWS = [
  { id: 'ram', label: 'Top 20 RAM', short: 'RAM' },
  { id: 'cpu', label: 'Top 20 CPU', short: 'CPU' },
  { id: 'priority', label: 'Top 20 Priority', short: 'Priority' },
  { id: 'combined', label: 'Combined 10+10', short: 'Combined' },
] as const;

export type ProcessViewId = (typeof PROCESS_VIEWS)[number]['id'];
export type ProcessMetric = 'ram' | 'cpu' | 'priority';

export interface ProcessMetrics {
  readonly rss: number;
  readonly cpu: number;
  readonly nice: number;
}

export interface ProcessSection<Process extends ProcessMetrics> {
  title: string;
  metric: ProcessMetric;
  rows: Process[];
}

export const PROCESS_VIEW_IDS = PROCESS_VIEWS.map((view) => view.id);
export const DEFAULT_PROCESS_VIEW = 'cpu';

// View lookup Map for O(1) id checks instead of repeated array scans.
const VIEW_BY_ID = new Map<string, (typeof PROCESS_VIEWS)[number]>(
  PROCESS_VIEWS.map((view) => [view.id, view]),
);

const byRam = <Process extends ProcessMetrics>(a: Process, b: Process): number => b.rss - a.rss;
const byCpu = <Process extends ProcessMetrics>(a: Process, b: Process): number => b.cpu - a.cpu;
// Lower nice = more favourable scheduling, so ascending nice ranks the highest
// priority processes first. Most processes sit at nice 0, so CPU breaks the tie
// and keeps the list from being an arbitrary slice of everything at zero.
const byPriority = <Process extends ProcessMetrics>(a: Process, b: Process): number =>
  a.nice - b.nice || b.cpu - a.cpu;

export function nextProcessView(currentId: unknown): ProcessViewId {
  const index = PROCESS_VIEW_IDS.findIndex((id) => id === currentId);
  return PROCESS_VIEW_IDS[(index < 0 ? 0 : index + 1) % PROCESS_VIEW_IDS.length];
}

// Returns one or more titled sections so "Combined" can show two rankings side
// by side without the callers special-casing it.
export function selectProcesses<Process extends ProcessMetrics>(
  processes: readonly Process[] | null | undefined,
  viewId: unknown,
): ProcessSection<Process>[] {
  // No full array copy — topK already materializes only the K winners.
  const list = Array.isArray(processes) ? processes : [];
  const top = (compare: (a: Process, b: Process) => number, count: number) =>
    topK(list, compare, count);
  const resolved = typeof viewId === 'string' && VIEW_BY_ID.has(viewId) ? viewId : 'cpu';

  switch (resolved) {
    case 'ram':
      return [{ title: 'Top 20 by RAM', metric: 'ram', rows: top(byRam, 20) }];
    case 'priority':
      return [{ title: 'Top 20 by Priority', metric: 'priority', rows: top(byPriority, 20) }];
    case 'combined':
      return [
        { title: 'Top 10 by RAM', metric: 'ram', rows: top(byRam, 10) },
        { title: 'Top 10 by CPU', metric: 'cpu', rows: top(byCpu, 10) },
      ];
    case 'cpu':
    default:
      return [{ title: 'Top 20 by CPU', metric: 'cpu', rows: top(byCpu, 20) }];
  }
}

export default {
  PROCESS_VIEWS,
  PROCESS_VIEW_IDS,
  DEFAULT_PROCESS_VIEW,
  nextProcessView,
  selectProcesses,
};
