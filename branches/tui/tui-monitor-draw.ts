// System monitor screen drawing + terminal resize handling.
import {
  MONITOR_FIELD_IDS,
} from '../shared/monitor-config.js';
import { joinHorizontal, padTo } from './monitor-render.js';
import { layoutOverhead, renderLayout } from './monitor-layouts.js';
import { buildFieldBlocks } from './monitor-fields.js';
import { pickLayout, resolveMonitorLayout } from './responsive.js';
import { debounce } from '../shared/perf/async.js';

const SIDE_LEGEND_WIDTH = 20;

// Host is intentionally loose — mixins add methods at runtime.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export function installTerminalResizeWatcher(host: Host): void {
  if (!process.stdout.isTTY || host._resizeHandler) return;
  host._resizeHandler = debounce(() => {
    host.terminalLayout = pickLayout({
      columns: process.stdout.columns,
      rows: process.stdout.rows,
    });
    if (host.onMonitorScreen) {
      const hinted = resolveMonitorLayout(host.terminalLayout, host.monitorLayout);
      if (hinted !== host.monitorLayout) host.monitorLayout = hinted;
      if (host.lastMonitorStats) drawMonitorScreen(host, host.lastMonitorStats);
    }
  }, 150);
  process.stdout.on('resize', host._resizeHandler);
}

export function drawMonitorScreen(host: Host, stats: unknown): void {
  const { dim, reset } = host.theme;
  host.lastMonitorStats = stats;
  host.terminalLayout = pickLayout({
    columns: process.stdout.columns,
    rows: process.stdout.rows,
  });
  const columns = host.terminalLayout.columns;
  const anyEnabled = MONITOR_FIELD_IDS.some((id: string) => host.monitorFields[id]);
  if (host.onMonitorScreen) {
    const hinted = resolveMonitorLayout(host.terminalLayout, host.monitorLayout);
    if (hinted !== host.monitorLayout) host.monitorLayout = hinted;
  }

  const sideLegend = host.monitorLegend === 'side' && anyEnabled;
  const legendWidth = sideLegend ? SIDE_LEGEND_WIDTH : 0;
  const contentWidth = Math.max(30, columns - 6 - legendWidth);
  const lineBudget = Math.max(20, contentWidth - layoutOverhead(host.monitorLayout));

  const ctx = host.monitorContext(lineBudget);
  const blocks = buildFieldBlocks(stats, host.monitorFields, ctx, {
    processView: host.processView,
  });
  host.monitorFocusIndex = blocks.length > 0
    ? Math.min(host.monitorFocusIndex, blocks.length - 1)
    : 0;

  let content = buildMonitorContent({
    host, stats, anyEnabled, blocks, ctx, contentWidth, dim, reset,
  });

  if (host.monitorLegend === 'top') {
    content = [...host.legendLines(ctx, false), '', ...content];
  }

  const chrome = host.monitorChrome(ctx);
  console.clear();
  chrome.lines.forEach((line: string) => console.log(line));
  host.clickTargets = chrome.targets;

  const rows = host.terminalLayout.rows;
  const visibleHeight = Math.max(5, rows - chrome.lines.length - 2);
  if (host.terminalLayout.warning) {
    console.log(`   ${dim}${host.terminalLayout.warning}${reset}`);
  }
  host.monitorMaxScroll = Math.max(0, content.length - visibleHeight);
  host.monitorScrollOffset = Math.min(host.monitorScrollOffset, host.monitorMaxScroll);

  let visible = content.slice(
    host.monitorScrollOffset,
    host.monitorScrollOffset + visibleHeight,
  );

  if (sideLegend) {
    visible = joinHorizontal(
      [visible.map((line: string) => padTo(line, contentWidth)), host.legendLines(ctx, true)],
      2,
    );
  }

  visible.forEach((line: string) => console.log(`   ${line}`));
  printScrollFooter({ host, content, visibleHeight, dim, reset });
}

type BuildMonitorContentOpts = {
  host: Host;
  stats: unknown;
  anyEnabled: boolean;
  blocks: unknown[];
  ctx: unknown;
  contentWidth: number;
  dim: string;
  reset: string;
};

function buildMonitorContent(opts: BuildMonitorContentOpts): string[] {
  const { host, stats, anyEnabled, blocks, ctx, contentWidth, dim, reset } = opts;
  if (!anyEnabled) {
    return [`${dim}Enable fields with [1]-[9] and [0] to display system diagnostics.${reset}`];
  }
  if (!stats) {
    return [`${dim}Collecting system data...${reset}`];
  }
  return renderLayout(host.monitorLayout, blocks, ctx, {
    width: contentWidth,
    focusIndex: host.monitorFocusIndex,
  });
}

type ScrollFooterOpts = {
  host: Host;
  content: string[];
  visibleHeight: number;
  dim: string;
  reset: string;
};

function printScrollFooter(opts: ScrollFooterOpts): void {
  const { host, content, visibleHeight, dim, reset } = opts;
  if (content.length > visibleHeight) {
    const below = content.length - (host.monitorScrollOffset + visibleHeight);
    console.log(
      `   ${dim}── ↑ ${host.monitorScrollOffset} hidden  │  ${below} hidden ↓ ──${reset}`,
    );
  } else {
    console.log(`   ${dim}${'─'.repeat(72)}${reset}`);
  }
}
