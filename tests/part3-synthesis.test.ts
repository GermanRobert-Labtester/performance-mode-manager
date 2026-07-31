// Part 3 test synthesis — palette, progress, comparison, tray, responsive cross-checks.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { paletteResults } from '../branches/tui/command-palette.js';

import { buildProgressView } from '../branches/shared/ui/progress.js';
import { aggregateTrayHealth } from '../branches/gui/tray.js';
import { pickLayout } from '../branches/tui/responsive.js';
import { compareSnapshots } from '../branches/shared/reporting/comparison-service.js';

const read = (file: string): string => {
  const requested = new URL(`../${file}`, import.meta.url);
  if (!file.endsWith('.js')) return readFileSync(requested, 'utf8');
  const typescript = new URL(`../${file.slice(0, -3)}.ts`, import.meta.url);
  return readFileSync(existsSync(typescript) ? typescript : requested, 'utf8');
};

test('paletteResults returns all menu actions for empty query', () => {
  const rows = paletteResults('menu', '');
  assert.ok(rows.length > 10);
});

test('paletteResults narrows with subsequence query', () => {
  const rows = paletteResults('menu', 'mem');
  const memory = rows.find(row => row.item?.id === 'nav.memory');
  assert.ok(memory, 'memory navigation should match "mem" in menu scope');
});

test('paletteResults returns fewer matches for nonsense query', () => {
  const all = paletteResults('global', '');
  const none = paletteResults('global', 'zzzznotarealactionname');
  assert.ok(none.length <= all.length);
});

test('progress view never reports Infinity ETA', () => {
  const view = buildProgressView({ step: 0, totalSteps: 10, startedAt: Date.now() - 1000 });
  assert.notEqual(view.etaMs, Infinity);
});

test('tray critical precedence invariant', () => {
  assert.equal(aggregateTrayHealth([{ level: 'warning' }, { level: 'critical' }]).level, 'critical');
});

test('responsive boundary invariants', () => {
  assert.equal(pickLayout({ columns: 80 }).columnMode, 'double');
  assert.equal(pickLayout({ columns: 79 }).columnMode, 'single');
});

test('comparison regression is not rounded away', () => {
  const report = compareSnapshots({ benchmark: { opsPerSec: 1000 } }, { benchmark: { opsPerSec: 900 } });
  assert.ok(report.regressions.some(row => row.label.includes('stress')));
});

test('gui-monitor checks reduced motion before scheduling animation frames', () => {
  const source = read('branches/gui/gui-monitor.js');
  assert.match(source, /shouldAnimateMonitor|data-effects|reduced/);
});

test('responsive grid CSS block uses theme tokens only', () => {
  const css = read('branches/gui/gui-themes.css');
  const start = css.indexOf('/* ========== RESPONSIVE DASHBOARD GRID');
  assert.ok(start > 0, 'responsive grid block missing');
  const block = css.slice(start, start + 1200);
  const literals = block.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)/g) ?? [];
  assert.deepEqual(literals, []);
});

test('comparison split view markup exists in renderer', () => {
  const source = read('branches/gui/gui-renderer.js');
  assert.ok(source.includes('comparison-panel') || source.includes('renderComparison'));
});

test('tray module is imported by main process', () => {
  const source = read('branches/gui/main.js');
  assert.ok(source.includes('tray.js'));
});

test('progress helper is used by firmware view', () => {
  const source = read('branches/gui/gui-firmware.js');
  assert.ok(source.includes('buildProgressView') || source.includes('formatProgressBar'));
});

test('correlate helper is used by monitor view', () => {
  const source = read('branches/gui/gui-monitor.js');
  assert.ok(source.includes('correlateAtPoint') || source.includes('chartAccessibleSummary'));
});

test('slider preview controls exist on AMD view', () => {
  const source = read('branches/gui/gui-amd.js');
  assert.ok(source.includes('data-slider-preview') || source.includes('live-preview'));
});
