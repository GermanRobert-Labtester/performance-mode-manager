// Terminal breakpoint arithmetic for monitor layout reflow.
// Pure function — no I/O, no escape codes.

export const DEFAULT_COLUMNS = 80;
export const DEFAULT_ROWS = 24;

/**
 * @param {{ columns?: number, rows?: number }} size
 * @returns {{
 *   columns: number,
 *   rows: number,
 *   columnMode: 'single' | 'double' | 'triple',
 *   heightMode: 'minimal' | 'compact' | 'full',
 *   layoutHint: string,
 *   warning: string | null,
 * }}
 */
export function pickLayout({ columns, rows } = {}) {
  const cols = Number.isFinite(columns) && columns > 0 ? Math.floor(columns) : DEFAULT_COLUMNS;
  const r = Number.isFinite(rows) && rows > 0 ? Math.floor(rows) : DEFAULT_ROWS;

  let columnMode = 'single';
  if (cols >= 120) columnMode = 'triple';
  else if (cols >= 80) columnMode = 'double';

  let heightMode = 'full';
  if (r < 24) heightMode = 'minimal';
  else if (r < 40) heightMode = 'compact';

  let layoutHint = 'grid';
  if (columnMode === 'single') layoutHint = 'dashboard';
  if (heightMode === 'minimal') layoutHint = 'ticker';

  let warning = null;
  if (cols < 80) warning = 'terminal too narrow — using single-column layout';
  if (r < 24) warning = 'terminal too small — showing minimal monitor view';

  return { columns: cols, rows: r, columnMode, heightMode, layoutHint, warning };
}

/**
 * Map responsive descriptor to an existing monitor layout id.
 * @param {ReturnType<typeof pickLayout>} layout
 * @param {string} currentLayout
 */
export function resolveMonitorLayout(layout, currentLayout = 'grid') {
  if (layout.heightMode === 'minimal') return 'ticker';
  if (layout.columnMode === 'single') return 'dashboard';
  if (layout.columnMode === 'triple') return 'grid';
  if (layout.heightMode === 'compact' && currentLayout === 'sidebar') return 'focus';
  return currentLayout;
}

export function shouldCollapseSecondaryPanels(layout) {
  return layout.heightMode === 'compact' || layout.heightMode === 'minimal';
}