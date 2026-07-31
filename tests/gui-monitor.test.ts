import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMonitorSettings, parseMonitorStats } from '../branches/gui/gui-monitor.js';

test('parseMonitorSettings admits only known settings and field identifiers', () => {
  const settings = parseMonitorSettings({
    fields: { perCoreCpu: true, disk: 'yes', invented: true },
    style: 'not-a-style',
    layout: 'not-a-layout',
    legend: 'bottom',
    bold: false,
    underline: 'yes',
    processView: 'not-a-view',
    focusIndex: -9,
    invented: true,
  });

  assert.equal(settings.fields.perCoreCpu, true);
  assert.equal(settings.fields.disk, false);
  assert.equal(Object.hasOwn(settings.fields, 'invented'), false);
  assert.equal(settings.layout, 'dashboard');
  assert.equal(settings.legend, 'top');
  assert.equal(settings.bold, false);
  assert.equal(settings.underline, false);
  assert.equal(settings.processView, 'cpu');
  assert.equal(settings.focusIndex, 0);
  assert.notEqual(settings.style, 'not-a-style');
});

test('parseMonitorSettings migrates only boolean legacy field choices', () => {
  const settings = parseMonitorSettings(null, {
    disk: true,
    network: 1,
    topProcesses: false,
    invented: true,
  });

  assert.equal(settings.fields.disk, true);
  assert.equal(settings.fields.network, false);
  assert.equal(settings.fields.topProcesses, false);
  assert.equal(Object.hasOwn(settings.fields, 'invented'), false);
});

test('parseMonitorStats derives aggregate CPU and RAM from the extended snapshot', () => {
  const stats = parseMonitorStats({
    perCoreCpu: [10, 30, Number.NaN, 120],
    memDetails: { total: 1_000, used: 400, available: 600 },
    topProcesses: [{ pid: 42, name: 'worker', user: 'alice', rss: 256, cpu: 12 }],
  });

  assert.ok(stats);
  assert.deepEqual(stats.perCoreCpu, [10, 30, 100]);
  assert.equal(stats.cpu, 140 / 3);
  assert.equal(stats.ram, 40);
  assert.equal(stats.topProcesses[0]?.pid, 42);
});

test('parseMonitorStats rejects invalid envelopes and bounds unsafe rows', () => {
  assert.equal(parseMonitorStats(null), null);
  const stats = parseMonitorStats({
    perCoreCpu: [-5, '80'],
    allDisks: [{ target: '/'.repeat(600), usedPercent: 150, usedBytes: -1, sizeBytes: 20 }],
    topProcesses: [
      { pid: 1, name: 'init' },
      { pid: -4, name: 'invalid' },
      { pid: '99', name: 'string-pid' },
    ],
  });

  assert.ok(stats);
  assert.deepEqual(stats.perCoreCpu, [0]);
  assert.equal(stats.allDisks[0]?.target.length, 500);
  assert.equal(stats.allDisks[0]?.usedPercent, 100);
  assert.equal(stats.allDisks[0]?.usedBytes, 0);
  assert.equal(stats.topProcesses.length, 1);
  assert.equal(stats.topProcesses[0]?.killable, false);
});
