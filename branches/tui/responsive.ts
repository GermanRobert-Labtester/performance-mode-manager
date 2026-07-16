// Terminal breakpoint arithmetic for monitor layout reflow.
// Pure function — no I/O, no escape codes. Fully typed (nocheck disabled).

export const DEFAULT_COLUMNS = 80;
export const DEFAULT_ROWS = 24;

export type ColumnMode = 'single' | 'double' | 'triple';
export type HeightMode = 'minimal' | 'compact' | 'full';

export interface TerminalSize {
  columns?: number;
  rows?: number;
}

export interface LayoutDescriptor {
  columns: number;
  rows: number;
  columnMode: ColumnMode;
  heightMode: HeightMode;
  layoutHint: string;
  warning: string | null;
}

/**
 * Choose column/height mode from terminal size.
 */
export function pickLayout({ columns, rows }: TerminalSize = {}): LayoutDescriptor {
  const cols = Number.isFinite(columns) && (columns as number) > 0
    ? Math.floor(columns as number)
    : DEFAULT_COLUMNS;
  const r = Number.isFinite(rows) && (rows as number) > 0
    ? Math.floor(rows as number)
    : DEFAULT_ROWS;

  let columnMode: ColumnMode = 'single';
  if (cols >= 120) columnMode = 'triple';
  else if (cols >= 80) columnMode = 'double';

  let heightMode: HeightMode = 'full';
  if (r < 24) heightMode = 'minimal';
  else if (r < 40) heightMode = 'compact';

  let layoutHint = 'grid';
  if (columnMode === 'single') layoutHint = 'dashboard';
  if (heightMode === 'minimal') layoutHint = 'ticker';

  let warning: string | null = null;
  if (cols < 80) warning = 'terminal too narrow — using single-column layout';
  if (r < 24) warning = 'terminal too small — showing minimal monitor view';

  return { columns: cols, rows: r, columnMode, heightMode, layoutHint, warning };
}

/**
 * Map responsive descriptor to an existing monitor layout id.
 */
export function resolveMonitorLayout(
  layout: LayoutDescriptor,
  currentLayout = 'grid',
): string {
  if (layout.heightMode === 'minimal') return 'ticker';
  if (layout.columnMode === 'single') return 'dashboard';
  if (layout.columnMode === 'triple') return 'grid';
  if (layout.heightMode === 'compact' && currentLayout === 'sidebar') return 'focus';
  return currentLayout;
}

export function shouldCollapseSecondaryPanels(layout: LayoutDescriptor): boolean {
  return layout.heightMode === 'compact' || layout.heightMode === 'minimal';
}
