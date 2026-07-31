import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseBootPlot,
  parseIntelligenceAction,
  parseSystemIntelligence,
} from '../branches/gui/gui-intelligence.js';

test('intelligence renderer validates and bounds snapshot collections', () => {
  const snapshot = parseSystemIntelligence({
    memory: {
      zramDevices: [{ name: 'zram0', algorithm: 'zstd', compRatio: 2.5 }, { name: null }],
      algorithmHints: [{ device: 'zram0', current: 'zstd', suggested: 'lz4', reason: 'CPU bound' }],
      pressure: { level: 'warning', some10: 12.5, suggestions: ['Review memory'] },
      zswap: { conflict: true },
      vm: { swappiness: 180, pageCluster: 0, zramTuning: { issues: ['page-cluster'] } },
    },
    boot: {
      available: true,
      snapshot: { timing: { totalSec: 8.5, userspaceSec: 5.5 } },
      diff: { regressions: [{ unit: 'slow.service', deltaSec: 2 }] },
      optimizations: [{ unit: 'NetworkManager-wait-online.service', action: 'mask', reason: 'slow', estimatedSavingSec: 4 }],
    },
    cpuThermal: {
      tempC: 75,
      sparkline: { min: 60, max: 80, points: [{ norm: 50, tempC: 75, throttling: false }] },
      epp: { presets: [{ label: 'Fast', value: 'performance' }, { label: 'Unsafe', value: 'shell' }] },
    },
    network: {
      sysctlRecommendations: [{ key: 'net.core.somaxconn', current: 128, value: 4096 }],
      throughput: { observed: { mbps: 100 } },
    },
    storage: {
      devices: [{
        name: 'nvme0n1', deviceClass: 'nvme', scheduler: 'none', needsChange: true,
        recommendation: { suggested: 'mq-deadline', reason: 'balanced' },
      }],
    },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.memory?.zramDevices.length, 1);
  assert.equal(snapshot.memory?.vm.needsTuning, true);
  assert.equal(snapshot.boot.timing.totalSec, 8.5);
  assert.equal(snapshot.cpuThermal?.sparkline?.points[0]?.norm, 1, 'CSS height input must be clamped');
  assert.equal(snapshot.network?.throughputMbps, 100);
  assert.equal(snapshot.storage?.devices[0]?.name, 'nvme0n1');
  assert.equal(parseSystemIntelligence(null), null);
});

test('intelligence renderer builds only centrally allowlisted fixes', () => {
  const snapshot = parseSystemIntelligence({
    network: { sysctlRecommendations: [{ key: 'net.core.somaxconn', value: 4096 }] },
  });
  assert.ok(snapshot);
  assert.deepEqual(parseIntelligenceAction('applyIoScheduler', {
    device: 'nvme0n1', scheduler: 'none',
  }, snapshot), {
    type: 'applyIoScheduler', params: { device: 'nvme0n1', scheduler: 'none' },
  });
  assert.deepEqual(parseIntelligenceAction('applyNetworkSysctl', {}, snapshot), {
    type: 'applyNetworkSysctl', params: { entries: [{ key: 'net.core.somaxconn', value: '4096' }] },
  });
  assert.equal(parseIntelligenceAction('applyIoScheduler', { device: '../sda', scheduler: 'none' }, snapshot), null);
  assert.equal(parseIntelligenceAction('maskService', { service: 'sshd' }, snapshot), null);
  assert.equal(parseIntelligenceAction('setEpp', { epp: 'performance;id' }, snapshot), null);
  assert.equal(parseIntelligenceAction('shell', {}, snapshot), null);
});

test('intelligence renderer refuses a network fix if any recommendation is unsafe', () => {
  const snapshot = parseSystemIntelligence({
    network: { sysctlRecommendations: [{ key: 'kernel.core_pattern', value: '|/tmp/run' }] },
  });
  assert.ok(snapshot);
  assert.equal(parseIntelligenceAction('applyNetworkSysctl', {}, snapshot), null);
});

test('boot SVG payload is bounded and must contain an SVG root', () => {
  assert.deepEqual(parseBootPlot({ svg: '<svg viewBox="0 0 1 1"></svg>' }), {
    svg: '<svg viewBox="0 0 1 1"></svg>',
  });
  assert.equal(parseBootPlot({ svg: '<html></html>' }), null);
  assert.equal(parseBootPlot({ svg: `<svg>${'x'.repeat(4 * 1024 * 1024)}</svg>` }), null);
  assert.equal(parseBootPlot(null), null);
});
