// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseDnfUpdates,
  classifyPackageImpact,
  predictUpgradeBootImpact,
} from '../branches/shared/monitoring/package-upgrade-intelligence.js';

test('parseDnfUpdates extracts pending packages', () => {
  const text = `
kernel.x86_64   6.14.0-123.fc44  6.14.0-124.fc44 updates
systemd.x86_64  257-2.fc44       257-3.fc44      updates
  `;
  const pkgs = parseDnfUpdates(text);
  assert.equal(pkgs.length, 2);
  assert.equal(pkgs[0].name, 'kernel.x86_64');
});

test('classifyPackageImpact flags kernel updates', () => {
  const impact = classifyPackageImpact({ name: 'kernel' });
  assert.equal(impact.category, 'kernel');
  assert.equal(impact.initrdRegen, true);
});

test('predictUpgradeBootImpact warns on kernel and systemd', () => {
  const prediction = predictUpgradeBootImpact([
    { name: 'kernel.x86_64', pending: '6.14.0-124' },
    { name: 'systemd.x86_64', pending: '257-3' },
  ], { currentBootSec: 20 });
  assert.ok(prediction.kernelUpdates.length === 1);
  assert.ok(prediction.systemdUpdates.length === 1);
  assert.ok(prediction.warnings.length >= 2);
});