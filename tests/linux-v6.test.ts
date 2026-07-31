import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V6_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-v6/feature-catalog.js';
import {
  aggregateV6Health, explainV6Query, synthesizePeripheralPosture, synthesizeDesktopPosture,
} from '../branches/shared/linux-v6/cross-subsystem-v6-intelligence.js';
import { getLinuxV6Snapshot } from '../branches/shared/linux-v6/index.js';
import { linuxV6RiskRule } from '../branches/shared/diagnosis/rules/linux-v6-risk.js';
import { asLinuxV6Query } from '../branches/shared/ipc-validators/linuxV6.js';
import { collectUsbMgmtIntelligence } from '../branches/shared/linux-v6/usb-mgmt-intelligence.js';
import { collectThunderboltIntelligence } from '../branches/shared/linux-v6/thunderbolt-intelligence.js';
import { collectKioskClassroomIntelligence } from '../branches/shared/linux-v6/kiosk-classroom-intelligence.js';

test('feature catalog has 200 entries across 20 subsystems', () => {
  assert.equal(LINUX_V6_FEATURES.length, 200);
  assert.equal(SUBSYSTEMS.length, 20);
  assert.equal(getFeatureById(1)?.subsystem, 'usb-mgmt');
  assert.equal(getFeatureById(1)?.title, 'USB Connection Timeline');
  assert.equal(getFeatureById(11)?.subsystem, 'thunderbolt-usb4');
  assert.equal(getFeatureById(191)?.subsystem, 'kiosk-classroom');
  assert.equal(getFeatureById(200)?.title, 'Shared Workstation Reset Verification');
});

test('countImplemented reports full collector wiring', () => {
  const stats = countImplemented();
  assert.equal(stats.total, 200);
  assert.equal(stats.implemented, 200);
  assert.equal(stats.pending, 0);
});

test('listBySubsystem returns 10 features each for USB and kiosk', () => {
  assert.equal(listBySubsystem('usb-mgmt').length, 10);
  assert.equal(listBySubsystem('kiosk-classroom').length, 10);
  assert.equal(listBySubsystem('usb-mgmt')[0].id, 1);
  assert.equal(listBySubsystem('kiosk-classroom')[0].id, 191);
});

test('every subsystem has exactly 10 features and unique ids', () => {
  const ids = new Set();
  for (const sub of SUBSYSTEMS) {
    const rows = listBySubsystem(sub);
    assert.equal(rows.length, 10, sub);
    for (const r of rows) {
      assert.ok(!ids.has(r.id), `duplicate id ${r.id}`);
      ids.add(r.id);
    }
  }
  assert.equal(ids.size, 200);
});

test('aggregateV6Health scores mixed statuses', () => {
  const health = aggregateV6Health({
    1: { status: 'ok' },
    2: { status: 'warning' },
    3: { status: 'info' },
  });
  assert.ok(health.score < 100);
  assert.ok(health.score > 0);
});

test('explainV6Query finds narratives by token', () => {
  const out = explainV6Query('flapping usb', {
    4: { status: 'warning', narrative: 'Flapping USB detector found reconnects', data: {} },
    5: { status: 'ok', narrative: 'unrelated', data: {} },
  });
  assert.ok(out.hits.some(h => h.id === 4));
});

test('synthesizePeripheralPosture handles missing modules', () => {
  const out = synthesizePeripheralPosture([{ moduleKey: 'usb-mgmt', available: false, features: {} }]);
  assert.ok(out.narrative);
});

test('synthesizeDesktopPosture samples portals and a11y', () => {
  const out = synthesizeDesktopPosture([
    { moduleKey: 'xdg-portals', available: true, features: {} },
    { moduleKey: 'a11y-desktop', available: false, features: {} },
  ]);
  assert.equal(out.status, 'info');
});

test('asLinuxV6Query validates input', () => {
  assert.equal(asLinuxV6Query(null), null);
  assert.equal(asLinuxV6Query('  usb flap  '), 'usb flap');
  assert.equal(asLinuxV6Query(12), null);
});

test('collectUsbMgmtIntelligence returns features 1–10', async () => {
  const out = await collectUsbMgmtIntelligence();
  for (let id = 1; id <= 10; id += 1) {
    assert.ok(out.features[id], `missing feature ${id}`);
    assert.equal(typeof out.features[id].status, 'string');
    assert.equal(typeof out.features[id].narrative, 'string');
  }
});

test('collectThunderboltIntelligence returns features 11–20', async () => {
  const out = await collectThunderboltIntelligence();
  for (let id = 11; id <= 20; id += 1) {
    assert.ok(out.features[id], `missing feature ${id}`);
  }
});

test('collectKioskClassroomIntelligence returns features 191–200', async () => {
  const out = await collectKioskClassroomIntelligence();
  for (let id = 191; id <= 200; id += 1) {
    assert.ok(out.features[id], `missing feature ${id}`);
  }
});

test('getLinuxV6Snapshot returns 200 features and catalog', async () => {
  const snap = await getLinuxV6Snapshot() as {
    featureCount: number;
    catalog: { total: number; implemented: number };
    crossSubsystem?: { health?: unknown };
    modules: unknown[];
  };
  assert.equal(snap.featureCount, 200);
  assert.equal(snap.catalog.total, 200);
  assert.equal(snap.catalog.implemented, 200);
  assert.ok(snap.crossSubsystem?.health);
  assert.ok(snap.modules.length === 20);
});

test('linuxV6RiskRule silent when healthy', () => {
  const findings = linuxV6RiskRule({
    linuxV6: {
      crossSubsystem: {
        health: { score: 90, level: 'ok' },
        peripherals: { status: 'ok', narrative: 'calm' },
        signals: [],
      },
    },
  });
  assert.equal(findings.length, 0);
});

test('linuxV6RiskRule emits when peripherals warning', () => {
  const findings = linuxV6RiskRule({
    linuxV6: {
      crossSubsystem: {
        health: { score: 50, level: 'warning' },
        peripherals: {
          status: 'warning',
          narrative: 'USB flapping detected',
          recommendations: ['Check cable'],
        },
        signals: [{ narrative: 'USB flap' }],
      },
    },
  });
  assert.ok(findings.length >= 1);
  assert.equal(findings[0].suggestedFix?.target, 'nav.linuxV6');
});
