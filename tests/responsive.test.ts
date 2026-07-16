// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pickLayout, resolveMonitorLayout, shouldCollapseSecondaryPanels, DEFAULT_COLUMNS, DEFAULT_ROWS,
} from '../branches/tui/responsive.js';

test('pickLayout defaults to 80x24 when size is unknown', () => {
  const layout = pickLayout({});
  assert.equal(layout.columns, DEFAULT_COLUMNS);
  assert.equal(layout.rows, DEFAULT_ROWS);
  assert.equal(layout.columnMode, 'double');
  assert.equal(layout.heightMode, 'compact');
});

test('pickLayout column breakpoints at 79/80 and 119/120', () => {
  assert.equal(pickLayout({ columns: 79 }).columnMode, 'single');
  assert.equal(pickLayout({ columns: 80 }).columnMode, 'double');
  assert.equal(pickLayout({ columns: 119 }).columnMode, 'double');
  assert.equal(pickLayout({ columns: 120 }).columnMode, 'triple');
});

test('pickLayout height breakpoints at 23/24 and 39/40', () => {
  assert.equal(pickLayout({ rows: 23 }).heightMode, 'minimal');
  assert.equal(pickLayout({ rows: 24 }).heightMode, 'compact');
  assert.equal(pickLayout({ rows: 39 }).heightMode, 'compact');
  assert.equal(pickLayout({ rows: 40 }).heightMode, 'full');
});

test('pickLayout handles absurd and invalid values', () => {
  assert.equal(pickLayout({ columns: 0, rows: -5 }).columns, DEFAULT_COLUMNS);
  assert.equal(pickLayout({ columns: 10000, rows: 200 }).columnMode, 'triple');
  assert.equal(pickLayout({ columns: undefined, rows: undefined }).columns, DEFAULT_COLUMNS);
});

test('pickLayout warns below minimum terminal size', () => {
  assert.match(pickLayout({ columns: 60 }).warning, /too narrow/);
  assert.match(pickLayout({ rows: 20 }).warning, /too small/);
});

test('resolveMonitorLayout maps breakpoints to layout ids', () => {
  assert.equal(resolveMonitorLayout(pickLayout({ columns: 60 })), 'dashboard');
  assert.equal(resolveMonitorLayout(pickLayout({ columns: 140 })), 'grid');
  assert.equal(resolveMonitorLayout(pickLayout({ rows: 20 })), 'ticker');
});

test('shouldCollapseSecondaryPanels is true for compact and minimal heights', () => {
  assert.equal(shouldCollapseSecondaryPanels(pickLayout({ rows: 30 })), true);
  assert.equal(shouldCollapseSecondaryPanels(pickLayout({ rows: 20 })), true);
  assert.equal(shouldCollapseSecondaryPanels(pickLayout({ rows: 48 })), false);
});