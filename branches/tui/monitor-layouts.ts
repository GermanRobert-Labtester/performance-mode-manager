// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// Six ways to arrange the same field blocks. Every layout takes the blocks that
// monitor-fields.js produced and returns finished screen lines, so none of them
// knows anything about CPU, disks, or batteries — only about space.

import { MONITOR_FIELDS } from '../shared/monitor-config.js';
import { plainWidth, padTo, truncate, joinHorizontal } from './monitor-render.js';

export const GAP = 2;
export const NAV_WIDTH = 20;

// How much horizontal room a layout spends on its own chrome before any field
// content gets a say. The app needs this up front to size the render context,
// since fields decide their internal columns from the width they'll actually get.
export function layoutOverhead(layoutId) {
  const borders = 4; // 2 box glyphs + 2 padding spaces
  return layoutId === 'sidebar' ? NAV_WIDTH + GAP + borders : borders;
}

function shortName(id) {
  return MONITOR_FIELDS.find(field => field.id === id)?.short ?? id;
}

// With every field enabled the summary strip is several times wider than any
// terminal, so chips wrap onto further lines instead of running off the edge.
function wrapChips(chips, width, separator) {
  if (!Array.isArray(chips) || chips.length === 0) return [];
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 80;
  const separatorWidth = plainWidth(separator);
  const lines = [];
  let line = '';
  let used = 0;

  chips.forEach(chip => {
    if (typeof chip !== 'string' || chip.length === 0) return;
    const chipWidth = plainWidth(chip);
    if (line !== '' && used + separatorWidth + chipWidth > safeWidth) {
      lines.push(line);
      line = '';
      used = 0;
    }
    line += line === '' ? chip : separator + chip;
    used += used === 0 ? chipWidth : separatorWidth + chipWidth;
  });

  if (line !== '') lines.push(line);
  return lines;
}

function summaryChips(blocks, ctx) {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .filter(block => block && typeof block === 'object')
    .map(block =>
      `${ctx.accent}${ctx.text.header}${shortName(block.id)}${ctx.reset} ${ctx.value(block.summary ?? '')}`
    );
}

function safeFocusIndex(blocks, focusIndex) {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0;
  const index = Number.isFinite(focusIndex) ? focusIndex : 0;
  return Math.min(Math.max(0, index), blocks.length - 1);
}

// The original arrangement, kept byte-for-byte in spirit: section headers
// stacked inside a single frame titled with the active style.
function dashboard(blocks, ctx, { width }) {
  const lines = [];
  blocks.forEach(block => {
    lines.push(`${ctx.accent}${ctx.text.header}▸ ${block.title}${ctx.reset}`);
    lines.push(...block.lines);
    lines.push('');
  });
  if (lines.length > 0) lines.pop();
  return ctx.box(ctx.style.name, lines, 40, width);
}

// Greedy packing rather than fixed columns: a panel is boxed at its natural
// width and only wraps to a new row when it genuinely won't fit, which avoids
// truncating content that contains escape codes.
function grid(blocks, ctx, { width }) {
  // Re-measure against the live terminal width so SIGWINCH / resize stays readable.
  const budget = Number.isFinite(width) && width > 20
    ? width
    : Math.max(40, process.stdout?.columns ?? 78);
  const boxes = blocks.map(block => ctx.box(block.title, block.lines, 24, budget));
  const rows = [];
  let row = [];
  let used = 0;

  boxes.forEach(box => {
    const boxWidth = Math.max(0, ...box.map(plainWidth));
    if (row.length > 0 && used + GAP + boxWidth > budget) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(box);
    used += (used > 0 ? GAP : 0) + boxWidth;
  });
  if (row.length > 0) rows.push(row);

  return rows.flatMap(cols => [...joinHorizontal(cols), '']);
}

function sidebar(blocks, ctx, { focusIndex, width }) {
  const index = safeFocusIndex(blocks, focusIndex);
  const nav = blocks.map((block, i) => {
    const selected = i === index;
    const label = truncate(block?.title ?? '?', NAV_WIDTH - 3);
    return selected
      ? padTo(`${ctx.accent}${ctx.text.header}▸ ${label}${ctx.reset}`, NAV_WIDTH)
      : padTo(`${ctx.dim}  ${label}${ctx.reset}`, NAV_WIDTH);
  });

  const selected = blocks[index];
  if (!selected) return [];
  // The detail pane only gets what the nav column left behind.
  const detail = ctx.box(selected.title, selected.lines ?? [], 30, width - NAV_WIDTH - GAP);
  return joinHorizontal([nav, detail]);
}

function focus(blocks, ctx, { focusIndex, width }) {
  const index = safeFocusIndex(blocks, focusIndex);
  const block = blocks[index];
  if (!block) return [];
  return [
    `${ctx.dim}Panel ${index + 1} of ${blocks.length} — ← / → to change${ctx.reset}`,
    '',
    ...ctx.box(block.title, block.lines ?? [], 60, width)
  ];
}

// Metrics condense to chips so the process table below always has room; this is
// the layout to sit in when you are hunting a runaway process.
function split(blocks, ctx, { width }) {
  const metrics = blocks.filter(block => block.id !== 'topProcesses');
  const processes = blocks.find(block => block.id === 'topProcesses');

  const chipLines = metrics.length > 0
    ? wrapChips(summaryChips(metrics, ctx), width - 4, `${ctx.dim}  │  ${ctx.reset}`)
    : [`${ctx.dim}No metric panels enabled — press [1]-[8] or [0].${ctx.reset}`];

  const top = ctx.box('Metrics', chipLines, 40, width);
  const bottom = processes
    ? ctx.box(processes.title, processes.lines, 40, width)
    : ctx.box('Processes', [
        `${ctx.dim}Enable [9] Top Processes to dock the process list here.${ctx.reset}`
      ], 40, width);

  return [...top, '', ...bottom];
}

function ticker(blocks, ctx, { width }) {
  if (blocks.length === 0) return [];
  return wrapChips(summaryChips(blocks, ctx), width, `${ctx.dim}  ·  ${ctx.reset}`);
}

const LAYOUTS = { dashboard, grid, sidebar, focus, split, ticker };

export function renderLayout(layoutId, blocks, ctx, opts = {}) {
  if (!Array.isArray(blocks) || blocks.length === 0) return [];
  const safeBlocks = blocks.filter(block => block && typeof block === 'object');
  if (safeBlocks.length === 0) return [];
  const render = LAYOUTS[layoutId] ?? LAYOUTS.dashboard;
  const focusIndex = safeFocusIndex(safeBlocks, opts.focusIndex ?? 0);
  return render(safeBlocks, ctx, { width: 78, ...opts, focusIndex });
}

export default { renderLayout };
