import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AmdView,
  parseAmdBenchmark,
  parseAmdCommand,
  parseAmdSnapshot,
} from '../branches/gui/gui-amd.js';

test('AMD renderer creates only allowlisted privileged commands', () => {
  assert.deepEqual(parseAmdCommand('apply-profile', { profileId: 'gaming' }), {
    action: 'apply-profile', profileId: 'gaming',
  });
  assert.deepEqual(parseAmdCommand('apply-dpm', { card: 'card2', level: 'high' }), {
    action: 'apply-dpm', card: 'card2', level: 'high',
  });
  assert.equal(parseAmdCommand('apply-profile', { profileId: '../gaming' }), null);
  assert.equal(parseAmdCommand('apply-dpm', { card: 'card0;id', level: 'high' }), null);
  assert.equal(parseAmdCommand('apply-dpm', { card: 'card0', level: 'turbo' }), null);
  assert.equal(parseAmdCommand('apply-pstate', { mode: 'active;id' }), null);
});

test('AMD renderer validates and bounds snapshot rows', () => {
  const snapshot = parseAmdSnapshot({
    hardware: { modelName: 'Ryzen', family: '19h', apu: true },
    ryzenadj: {
      available: true,
      profiles: {
        gaming: { id: 'gaming', label: 'Gaming', description: 'Fast' },
        unsafe: { id: '../escape', label: 'Unsafe', description: 'Invalid' },
      },
    },
    scenario: { profileId: 'battery', reason: 'On battery', profile: { label: 'Battery' } },
    pstate: { modes: [{ id: 'active', label: 'Active', tradeoff: 'Responsive' }, { id: 'bad' }] },
    gpu: {
      devices: [
        { card: 'card0', vbios: '<firmware>', powerLimitPercent: 80 },
        { card: '../card1', vbios: 'invalid' },
      ],
    },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.ryzenadj.profiles.length, 1);
  assert.equal(snapshot.scenario?.profileId, 'battery');
  assert.equal(snapshot.pstate.modes.length, 1);
  assert.equal(snapshot.gpu.devices.length, 1);
  assert.equal(snapshot.gpu.devices[0]?.powerLimitPercent, 80);
  assert.equal(parseAmdSnapshot('invalid'), null);
});

test('AMD benchmark uses the BenchmarkService throughput contract', () => {
  assert.deepEqual(parseAmdBenchmark({ available: true, opsPerSec: 4567.8 }), {
    available: true, opsPerSec: 4567.8, note: null,
  });
  assert.equal(parseAmdBenchmark({ available: true, score: 99 }).opsPerSec, 99);
  assert.equal(parseAmdBenchmark({ available: true, opsPerSec: 'fast' }).opsPerSec, null);
});

test('AMD GPU previews are isolated per card and expose slider values', () => {
  const view = new AmdView({
    getAmdSnapshot: async () => ({}),
    applyRyzenadjProfile: async () => ({}),
    installRyzenadjService: async () => ({}),
    applyAmdGpuDpmLevel: async () => ({}),
    applyKernelParam: async () => ({}),
    authenticateFresh: async () => ({ ok: true }),
    runBenchmark: async () => ({}),
  });
  view.previewPowerByCard.set('card0', 75);
  const card0 = view.renderGpuPowerSlider({
    card: 'card0', vbios: '', busyPercent: null, powerW: null, edgeTempC: null,
    vramUsedBytes: null, dpmLevel: 'auto', powerLimitPercent: 90,
  });
  const card1 = view.renderGpuPowerSlider({
    card: 'card1', vbios: '', busyPercent: null, powerW: null, edgeTempC: null,
    vramUsedBytes: null, dpmLevel: 'auto', powerLimitPercent: 85,
  });
  assert.match(card0, /value="75"/);
  assert.match(card0, /is-preview/);
  assert.match(card1, /value="85"/);
  assert.doesNotMatch(card1, /is-preview/);
});
