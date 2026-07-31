import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V3_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-v3/feature-catalog.js';
import {
  parseFeatureManifest, checkKernelCompat,
} from '../branches/shared/linux-v3/feature-manifest.js';
import { DataBus } from '../branches/shared/linux-v3/data-bus.js';
import { PollManager } from '../branches/shared/linux-v3/poll-manager.js';
import { detectDistroFromOsRelease, resolvePackageManager } from '../branches/shared/linux-v3/distro-abstraction.js';
import { aggregateHealth } from '../branches/shared/linux-v3/health-score-aggregator.js';
import {
  synthesizeEncryptionPosture, deriveSignalsFromSnapshots,
} from '../branches/shared/linux-v3/cross-subsystem-v3-intelligence.js';
import { auditSearchIndex } from '../branches/shared/linux-v3/qol-enhancements-intelligence.js';
import { parsePodmanInfoRootless } from '../branches/shared/linux-v3/container-intelligence.js';
import { getLinuxV3Snapshot } from '../branches/shared/linux-v3/index.js';

test('feature catalog has 204 entries', () => {
  assert.equal(LINUX_V3_FEATURES.length, 204);
  assert.equal(getFeatureById(1)?.subsystem, 'architecture');
  assert.equal(getFeatureById(21)?.subsystem, 'container-oci');
  assert.equal(getFeatureById(204)?.subsystem, 'cross-subsystem-v3');
});

test('countImplemented reports full collector wiring', () => {
  const stats = countImplemented();
  assert.equal(stats.total, 204);
  assert.equal(stats.implemented, 204);
  assert.ok(SUBSYSTEMS.length >= 17);
});

test('parseFeatureManifest reads sections and values', () => {
  const parsed = parseFeatureManifest(`
[meta]
title = "demo"
kernel = ">= 6.1"
enabled = true
`);
  assert.equal(parsed.meta?.title, 'demo');
  assert.equal(parsed.meta?.kernel, '>= 6.1');
  assert.equal(parsed.meta?.enabled, true);
});

test('checkKernelCompat honors >= requirement', () => {
  const ok = checkKernelCompat('6.12.3-200.fc44.x86_64', { op: '>=', major: 6, minor: 1, patch: 0 });
  assert.equal(ok.compatible, true);
});

test('DataBus pub/sub delivers events', () => {
  const bus = new DataBus();
  const seen = [];
  bus.on('test', payload => seen.push(payload));
  bus.emit('test', { ok: true });
  assert.equal(seen.length, 1);
});

test('PollManager coalesces concurrent polls', async () => {
  const bus = new DataBus();
  const mgr = new PollManager({ bus });
  let calls = 0;
  mgr.register('demo', async () => {
    calls += 1;
    return { n: calls };
  }, { intervalMs: 50_000 });
  const [a, b] = await Promise.all([mgr.poll('demo'), mgr.poll('demo')]);
  assert.equal(calls, 1);
  assert.deepEqual(a?.result, { n: 1 });
  assert.deepEqual(b?.result, { n: 1 });
});

test('detectDistroFromOsRelease recognizes fedora', () => {
  const distro = detectDistroFromOsRelease('ID=fedora\nVERSION_ID=44\n');
  assert.equal(distro, 'fedora');
  assert.equal(resolvePackageManager(distro), 'dnf');
});

test('aggregateHealth scores warning features', () => {
  const score = aggregateHealth([
    { id: '1', status: 'warning', label: 'warn' },
    { id: '2', status: 'ok', label: 'fine' },
  ]);
  assert.ok(score.score < 100);
});

test('synthesizeEncryptionPosture returns feature 195', () => {
  const out = synthesizeEncryptionPosture({ luks: [] });
  assert.ok(out.features[195]);
});

test('deriveSignalsFromSnapshots collects warning signals', () => {
  const signals = deriveSignalsFromSnapshots([{
    available: true,
    features: {
      10: {
        status: 'warning',
        data: {},
        narrative: 'network firewall gap',
        recommendations: [],
      },
    },
  }]);
  assert.ok(signals.includes('warning'));
});

test('auditSearchIndex reports registry availability', () => {
  const out = auditSearchIndex();
  assert.equal(out.features[159].status, 'ok');
  const data = out.features[159].data;
  assert.ok(typeof data === 'object' && data !== null && Number(Reflect.get(data, 'count')) > 0);
});

test('parsePodmanInfoRootless detects rootless mode', () => {
  const info = parsePodmanInfoRootless({ host: { rootless: true } });
  assert.equal(info.rootless, true);
});

test('getLinuxV3Snapshot returns 204 features', async () => {
  const snap = await getLinuxV3Snapshot();
  assert.ok(snap.available || snap.featureCount > 0);
  assert.equal(snap.catalog.total, 204);
  assert.equal(snap.catalog.implemented, 204);
  assert.equal(Object.keys(snap.features ?? {}).length, 204);
  assert.ok(snap.features[1]);
  assert.ok(snap.features[195]);
  assert.ok(snap.features[204]);
  assert.ok(snap.crossSubsystem?.health || snap.crossSubsystem?.aggregate);
});

test('listBySubsystem filters architecture features', () => {
  const arch = listBySubsystem('architecture');
  assert.equal(arch.length, 20);
  assert.equal(arch[0].id, 1);
});
