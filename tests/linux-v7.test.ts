// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V7_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-v7/feature-catalog.js';
import {
  aggregateV7Health, explainV7Query, synthesizeTracingPosture,
} from '../branches/shared/linux-v7/cross-subsystem-v7-intelligence.js';
import { getLinuxV7Snapshot } from '../branches/shared/linux-v7/index.js';
import { linuxV7RiskRule } from '../branches/shared/diagnosis/rules/linux-v7-risk.js';
import { asLinuxV7Query } from '../branches/shared/ipc-validators/linuxV7.js';
import { collectProcSyscallIntelligence } from '../branches/shared/linux-v7/proc-syscall-intelligence.js';
import { collectContainersPkgIntelligence } from '../branches/shared/linux-v7/containers-pkg-intelligence.js';

test('feature catalog has 200 entries across 20 subsystems', () => {
  assert.equal(LINUX_V7_FEATURES.length, 200);
  assert.equal(SUBSYSTEMS.length, 20);
  assert.equal(getFeatureById(1)?.title, 'strace Explorer');
  assert.equal(getFeatureById(200)?.title, 'Distrobox Environment Manager');
  assert.equal(getFeatureById(21)?.subsystem, 'ebpf-bcc');
});

test('countImplemented is complete', () => {
  const s = countImplemented();
  assert.equal(s.total, 200);
  assert.equal(s.implemented, 200);
});

test('each subsystem has 10 unique features', () => {
  const ids = new Set();
  for (const sub of SUBSYSTEMS) {
    const rows = listBySubsystem(sub);
    assert.equal(rows.length, 10, sub);
    for (const r of rows) {
      assert.ok(!ids.has(r.id));
      ids.add(r.id);
    }
  }
  assert.equal(ids.size, 200);
});

test('aggregateV7Health and explain work', () => {
  const health = aggregateV7Health({ 1: { status: 'ok' }, 2: { status: 'warning' } });
  assert.ok(health.score > 0 && health.score < 100);
  const out = explainV7Query('strace explorer', {
    1: { status: 'ok', narrative: 'strace Explorer ready', data: {} },
  });
  assert.ok(out.hits.some(h => h.id === 1));
});

test('synthesizeTracingPosture handles empty', () => {
  const out = synthesizeTracingPosture([]);
  assert.ok(out.narrative);
});

test('asLinuxV7Query validates', () => {
  assert.equal(asLinuxV7Query(null), null);
  assert.equal(asLinuxV7Query('  perf  '), 'perf');
  assert.equal(asLinuxV7Query(9), null);
});

test('collectors emit expected ranges', async () => {
  const a = await collectProcSyscallIntelligence();
  for (let id = 1; id <= 10; id += 1) assert.ok(a.features[id], id);
  const b = await collectContainersPkgIntelligence();
  for (let id = 191; id <= 200; id += 1) assert.ok(b.features[id], id);
});

test('getLinuxV7Snapshot returns full catalog', async () => {
  const snap = await getLinuxV7Snapshot();
  assert.equal(snap.featureCount, 200);
  assert.equal(snap.modules.length, 20);
  assert.ok(snap.crossSubsystem?.health);
});

test('linuxV7RiskRule silent when healthy', () => {
  assert.equal(linuxV7RiskRule({
    linuxV7: { crossSubsystem: { health: { score: 90, level: 'ok' }, tracing: { status: 'ok' }, signals: [] } },
  }).length, 0);
});

test('linuxV7RiskRule navigates on tracing warning', () => {
  const f = linuxV7RiskRule({
    linuxV7: {
      crossSubsystem: {
        health: { score: 40, level: 'warning' },
        tracing: { status: 'warning', narrative: 'perf missing', recommendations: ['install perf'] },
        signals: [{ narrative: 'perf missing' }],
      },
    },
  });
  assert.ok(f.length >= 1);
  assert.equal(f[0].suggestedFix.target, 'nav.linuxV7');
});
