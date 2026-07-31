import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V5_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-v5/feature-catalog.js';
import {
  aggregateV5Health, explainV5Query, synthesizeStorageFabricPosture,
} from '../branches/shared/linux-v5/cross-subsystem-v5-intelligence.js';
import { getLinuxV5Snapshot } from '../branches/shared/linux-v5/index.js';
import { linuxV5RiskRule } from '../branches/shared/diagnosis/rules/linux-v5-risk.js';
import { asLinuxV5Query } from '../branches/shared/ipc-validators/linuxV5.js';
import { collectLvmDmIntelligence } from '../branches/shared/linux-v5/lvm-dm-intelligence.js';
import { collectNetfsIntelligence } from '../branches/shared/linux-v5/netfs-intelligence.js';
import type { RuntimeFeature } from '../branches/shared/linux-deep/helpers.js';

test('feature catalog has 240 entries across 24 subsystems', () => {
  assert.equal(LINUX_V5_FEATURES.length, 240);
  assert.equal(SUBSYSTEMS.length, 24);
  assert.equal(getFeatureById(1)?.subsystem, 'lvm-dm');
  assert.equal(getFeatureById(11)?.subsystem, 'netfs');
  assert.equal(getFeatureById(121)?.subsystem, 'gaming');
  assert.equal(getFeatureById(240)?.subsystem, 'android-mobile');
});

test('countImplemented reports full collector wiring', () => {
  const stats = countImplemented();
  assert.equal(stats.total, 240);
  assert.equal(stats.implemented, 240);
});

test('listBySubsystem returns 10 features each for LVM and Android', () => {
  assert.equal(listBySubsystem('lvm-dm').length, 10);
  assert.equal(listBySubsystem('android-mobile').length, 10);
  assert.equal(listBySubsystem('lvm-dm')[0].id, 1);
  assert.equal(listBySubsystem('android-mobile')[0].id, 231);
});

test('aggregateV5Health scores mixed statuses', () => {
  const health = aggregateV5Health({
    1: { status: 'ok' },
    2: { status: 'warning' },
    3: { status: 'info' },
  });
  assert.ok(health.score < 100);
  assert.ok(health.score > 0);
});

test('explainV5Query finds narratives by token', () => {
  const out = explainV5Query('thin pool', {
    4: { status: 'warning', narrative: 'Thin-pool metadata headroom low', data: {} },
    5: { status: 'ok', narrative: 'unrelated', data: {} },
  });
  assert.ok(out.hits.some(h => h.id === 4));
});

test('synthesizeStorageFabricPosture handles missing LVM', () => {
  const out = synthesizeStorageFabricPosture([{ moduleKey: 'lvm-dm', available: false, features: {} }]);
  assert.ok(out.narrative);
});

test('asLinuxV5Query validates input', () => {
  assert.equal(asLinuxV5Query(null), null);
  assert.equal(asLinuxV5Query('  lvm thin  '), 'lvm thin');
  assert.equal(asLinuxV5Query(12), null);
});

test('collectLvmDmIntelligence returns features 1–10', async () => {
  const out = await collectLvmDmIntelligence();
  const features: Readonly<Record<number, RuntimeFeature | undefined>> = out.features;
  for (let id = 1; id <= 10; id += 1) {
    const feature = features[id];
    assert.ok(feature, `missing feature ${id}`);
    assert.equal(typeof feature.status, 'string');
  }
});

test('collectNetfsIntelligence returns features 11–20', async () => {
  const out = await collectNetfsIntelligence();
  for (let id = 11; id <= 20; id += 1) {
    assert.ok(out.features[id], `missing feature ${id}`);
  }
});

test('linuxV5RiskRule navigates to nav.linuxV5 on elevated risk', () => {
  const findings = linuxV5RiskRule({
    linuxV5: {
      crossSubsystem: {
        storage: {
          status: 'warning',
          narrative: 'Thin pool risk',
          data: { score: 55 },
          recommendations: ['Grow metadata'],
        },
        health: { score: 55, level: 'warning' },
      },
    },
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].suggestedFix?.target, 'nav.linuxV5');
});

test('getLinuxV5Snapshot returns 240 features', async () => {
  const snap = await getLinuxV5Snapshot() as {
    catalog: { total: number; implemented: number };
    features: Record<string, { status?: string }>;
    crossSubsystem?: { health?: unknown };
    modules?: unknown[];
  };
  assert.equal(snap.catalog.total, 240);
  assert.equal(snap.catalog.implemented, 240);
  assert.equal(Object.keys(snap.features).length, 240);
  assert.ok(snap.features[1]);
  assert.ok(snap.features[240]);
  assert.ok(snap.crossSubsystem?.health);
  assert.equal(snap.modules?.length, 24);
  // Every status must be a string (never boolean true/false)
  for (const [id, feat] of Object.entries(snap.features)) {
    assert.equal(typeof feat.status, 'string', `feature ${id} status not string`);
  }
});
