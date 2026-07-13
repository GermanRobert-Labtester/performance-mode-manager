// What the System Monitor can show and how it can be arranged. This is the
// vocabulary both front-ends share; each renders it in its own idiom (the TUI
// draws boxes with escape codes, the GUI drives CSS off the same ids).

// `key` is the TUI's toggle keystroke. The GUI ignores it, but keeping the two
// lists in one place is what stops the field sets from drifting apart again.
export const MONITOR_FIELDS = [
  { id: 'perCoreCpu',   key: '1', label: 'Per-Core CPU',  short: 'Cores' },
  { id: 'disk',         key: '2', label: 'Root Disk',     short: 'Disk' },
  { id: 'network',      key: '3', label: 'Network',       short: 'Net' },
  { id: 'uptime',       key: '4', label: 'Uptime & Load', short: 'Uptime' },
  { id: 'cpuDetails',   key: '5', label: 'CPU Details',   short: 'CPU' },
  { id: 'memDetails',   key: '6', label: 'Memory Detail', short: 'Mem' },
  { id: 'allDisks',     key: '7', label: 'All Disks',     short: 'Disks' },
  { id: 'battery',      key: '8', label: 'Battery',       short: 'Batt' },
  { id: 'topProcesses', key: '9', label: 'Top Processes', short: 'Procs' },
  { id: 'sysInfo',      key: '0', label: 'System Info',   short: 'Sys' }
];

export const MONITOR_FIELD_IDS = MONITOR_FIELDS.map(field => field.id);

export const MONITOR_LAYOUTS = [
  {
    id: 'dashboard',
    name: 'Full Dashboard',
    description: 'Every enabled panel stacked in one scrolling column.'
  },
  {
    id: 'grid',
    name: 'Compact Grid',
    description: 'Panels tiled side by side, trimmed to the essentials.'
  },
  {
    id: 'sidebar',
    name: 'Sidebar Nav',
    description: 'Panel list on the left, one panel in detail on the right.'
  },
  {
    id: 'focus',
    name: 'Focus Mode',
    description: 'A single panel, expanded. Cycle panels with ← / →.'
  },
  {
    id: 'split',
    name: 'Split View',
    description: 'Metric summaries on top, the process list docked below.'
  },
  {
    id: 'ticker',
    name: 'Minimal Ticker',
    description: 'One condensed line. Everything, nothing else.'
  }
];

export const MONITOR_LAYOUT_IDS = MONITOR_LAYOUTS.map(layout => layout.id);
export const DEFAULT_LAYOUT = 'dashboard';

// Where the key/field legend sits. 'top' is the original horizontal strip;
// 'side' moves it into a vertical column down the right edge.
export const LEGEND_POSITIONS = ['top', 'side'];
export const DEFAULT_LEGEND = 'top';

// Layouts that select one panel at a time, so the app knows when ← / → should
// move a selection instead of doing nothing.
export const SINGLE_PANEL_LAYOUTS = new Set(['sidebar', 'focus']);

export function nextIn(list, current) {
  const index = list.indexOf(current);
  return list[(index + 1) % list.length];
}

// Cycling forward through 15 styles to reach the one you just passed is no fun,
// so every cycling control has a reverse.
export function prevIn(list, current) {
  const index = list.indexOf(current);
  return list[(index - 1 + list.length) % list.length];
}

export default {
  MONITOR_FIELDS,
  MONITOR_FIELD_IDS,
  MONITOR_LAYOUTS,
  MONITOR_LAYOUT_IDS,
  DEFAULT_LAYOUT,
  LEGEND_POSITIONS,
  DEFAULT_LEGEND,
  SINGLE_PANEL_LAYOUTS,
  nextIn,
  prevIn
};
