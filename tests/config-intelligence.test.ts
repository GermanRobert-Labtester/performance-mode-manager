// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSysctlFile,
  mergeSysctlSources,
  recommendDracutOptimizations,
} from '../branches/shared/monitoring/config-intelligence.js';

test('parseSysctlFile reads key=value pairs', () => {
  const entries = parseSysctlFile('vm.swappiness = 180\n# comment\nnet.core.rmem_max=212992', '/etc/sysctl.d/99-test.conf');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].key, 'vm.swappiness');
});

test('mergeSysctlSources detects file conflicts', () => {
  const merged = mergeSysctlSources([
    { key: 'vm.swappiness', value: '60', source: '/etc/sysctl.conf' },
    { key: 'vm.swappiness', value: '180', source: '/etc/sysctl.d/99-zram.conf' },
  ], {});
  assert.equal(merged.conflicts.length, 1);
});

test('recommendDracutOptimizations suggests hostonly on NVMe systems', () => {
  const suggestions = recommendDracutOptimizations({}, { hasSingleRootFs: true, rotationalDisks: 0 });
  assert.ok(suggestions.some(s => s.key === 'hostonly'));
});