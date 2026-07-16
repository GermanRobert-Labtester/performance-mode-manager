// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseHardwareInventory,
  pruneDracutModules,
  generateOptimizedDracutConf,
  adviseHostonlyMode,
  buildCompressionPareto,
  parseMicrocodeStatus,
} from '../branches/shared/monitoring/boot-optimization-intelligence.js';

test('parseHardwareInventory detects NVMe laptop profile', () => {
  const profile = parseHardwareInventory({
    lspci: 'NVMe controller',
    mounts: '/dev/nvme0n1p2 / ext4 rw 0 0',
    cpuInfo: 'AuthenticAMD',
    dmi: { chassis_type: 'Notebook', product_name: 'IdeaPad' },
  });
  assert.equal(profile.hasNvme, true);
  assert.equal(profile.isLaptop, true);
  assert.equal(profile.rootFs, 'ext4');
});

test('pruneDracutModules omits network stack when no NIC', () => {
  const omit = pruneDracutModules({ hasEthernet: false, hasWifi: false, hasBtrfs: false, hasNvme: true });
  assert.ok(omit.includes('nfs'));
  assert.ok(omit.includes('btrfs'));
});

test('generateOptimizedDracutConf includes omit_dracutmodules', () => {
  const conf = generateOptimizedDracutConf({ hasNvme: true, hasAmdCpu: true, hasEthernet: true });
  assert.match(conf, /omit_dracutmodules/);
  assert.match(conf, /early_microcode=yes/);
});

test('adviseHostonlyMode recommends strict for laptop NVMe', () => {
  const advice = adviseHostonlyMode({ isLaptop: true, hasNvme: true });
  assert.match(advice.recommendation, /strict/);
  assert.equal(advice.fallbackGeneric, true);
});

test('buildCompressionPareto prefers fast decompress on NVMe', () => {
  const pareto = buildCompressionPareto({ initrdSizeMb: 50, initrdTimeSec: 1.0, hasNvme: true });
  assert.ok(pareto.recommended);
  assert.ok(pareto.points.length >= 4);
});

test('parseMicrocodeStatus flags missing early microcode', () => {
  const status = parseMicrocodeStatus({ ucodeConfText: '', amdUcodePresent: false });
  assert.equal(status.ok, false);
  assert.ok(status.issues.length > 0);
});