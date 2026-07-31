import assert from 'node:assert/strict';
import test from 'node:test';
import { matchLogPatterns, rankRemediationSuggestions } from '../branches/shared/monitoring/log-pattern-analyzer.js';
import { analyzeI2cHealth, parseI2cTimeoutLine } from '../branches/shared/monitoring/i2c-health-intelligence.js';
import { analyzeCompositorHealth, parseKwinJournalLine } from '../branches/shared/monitoring/kwin-compositor-intelligence.js';
import { buildCleanupPlan } from '../branches/shared/monitoring/storage-cleanup-intelligence.js';
import { analyzeRpmHealth } from '../branches/shared/monitoring/rpm-health-intelligence.js';
import { parseDockerPsLine } from '../branches/shared/monitoring/docker-intelligence.js';
import { analyzeElectronHealth } from '../branches/shared/monitoring/electron-telemetry-intelligence.js';
import { i2cTimeoutRule } from '../branches/shared/diagnosis/rules/i2c-timeout.js';
import { kernelLogPatternsRule } from '../branches/shared/diagnosis/rules/kernel-log-patterns.js';

test('matchLogPatterns detects i2c_designware timeout', () => {
  const hits = matchLogPatterns(['i2c_designware AMDI0010:02: Timeout waiting for bus ready']);
  assert.equal(hits[0].id, 'i2c-designware-timeout');
  assert.ok(hits[0].confidence >= 0.8);
});

test('rankRemediationSuggestions sorts by confidence', () => {
  const hits = matchLogPatterns([
    'pipewire buffer underrun',
    'i2c_designware: Timeout waiting for bus ready',
  ]);
  const ranked = rankRemediationSuggestions([...hits].reverse());
  assert.equal(ranked[0].id, 'i2c-designware-timeout');
});

test('analyzeI2cHealth flags cascade risk', () => {
  const events = Array.from({ length: 5 }, (_, i) => ({
    message: `i2c_designware timeout #${i}`,
  }));
  const analysis = analyzeI2cHealth({ events });
  assert.equal(analysis.cascadeRisk, true);
  assert.ok(analysis.confidence >= 0.8);
});

test('parseI2cTimeoutLine extracts controller', () => {
  const row = parseI2cTimeoutLine('i2c-3 AMDI0010:02: timeout');
  assert.ok(row);
  assert.equal(row.severity, 'error');
});

test('parseKwinJournalLine detects lag warning', () => {
  const row = parseKwinJournalLine('kwin_wayland: event processing lagging behind');
  assert.equal(row?.kind, 'lag');
});

test('analyzeCompositorHealth reports degraded on repeated lag', () => {
  const events = Array.from({ length: 4 }, () => ({ message: 'kwin event processing lagging behind' }));
  const health = analyzeCompositorHealth({ events, wayland: true });
  assert.equal(health.health, 'degraded');
});

test('buildCleanupPlan totals recoverable space', () => {
  const plan = buildCleanupPlan([
    { label: 'journal', bytes: 1024 ** 3 },
    { label: 'docker', bytes: 512 * 1024 ** 2 },
  ]);
  assert.ok(plan.totalMb > 1000);
});

test('analyzeRpmHealth flags broken dependencies', () => {
  const analysis = analyzeRpmHealth({ brokenDeps: ['package X has Requires'], vaLines: [] });
  assert.equal(analysis.healthy, false);
});

test('parseDockerPsLine parses docker ps output', () => {
  const row = parseDockerPsLine('abc123def456  nginx  "/docker-entrypoint"  2 hours ago  Up 2 hours  80/tcp  web');
  assert.ok(row);
  assert.equal(row.running, true);
});

test('analyzeElectronHealth flags high GPU process CPU', () => {
  const health = analyzeElectronHealth({
    processes: [{ pid: 1, name: 'electron', command: 'electron --type=gpu-process', cpu: 45 }],
    compositorLag: 0,
  });
  assert.equal(health.degraded, true);
});

test('i2cTimeoutRule emits finding on cascade risk', () => {
  const events = Array.from({ length: 4 }, () => ({ message: 'i2c_designware timeout' }));
  const findings = i2cTimeoutRule({ platformHealth: { i2c: { recentEvents: events } } });
  assert.equal(findings[0].id, 'i2c-cascade-risk');
  assert.ok(findings[0].suggestedFix);
});

test('kernelLogPatternsRule surfaces log pattern hits', () => {
  const patterns = matchLogPatterns(['amdgpu DMCUB is not responding']);
  const findings = kernelLogPatternsRule({ platformHealth: { logPatterns: patterns } });
  assert.ok(findings.length >= 1);
  assert.ok(findings[0].confidence);
});
