import assert from 'node:assert/strict';
import test from 'node:test';

import {
  automationActionSucceeded,
  parseAutomationRule,
  parseAutomationSnapshot,
} from '../branches/gui/gui-automation.js';

test('automation renderer preserves complete normalized rule semantics', () => {
  const rule = parseAutomationRule({
    id: 'app-steam',
    name: 'Steam launch',
    enabled: false,
    priority: 70,
    restoreOnExit: true,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'time', startHour: 18, endHour: 23, days: [5, 6] },
        { signal: 'app_running', executables: ['steam', 'steamwebhelper'] },
        { signal: 'power_source', source: 'low_battery', lowBelowPercent: 15 },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-performance' } },
  });

  assert.ok(rule);
  assert.deepEqual(rule.conditions.clauses, [
    { signal: 'time', startHour: 18, endHour: 23, days: [5, 6] },
    { signal: 'app_running', executables: ['steam', 'steamwebhelper'] },
    { signal: 'power_source', source: 'low_battery', lowBelowPercent: 15 },
  ]);
  assert.equal(rule.restoreOnExit, true);
});

test('automation renderer rejects malformed rules before privileged IPC', () => {
  const base = {
    id: 'rule-valid',
    name: 'Valid',
    conditions: { op: 'and', clauses: [{ signal: 'idle', seconds: 60 }] },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  };
  assert.ok(parseAutomationRule(base));
  assert.equal(parseAutomationRule({ ...base, id: '../escape' }), null);
  assert.equal(parseAutomationRule({ ...base, conditions: { op: 'and', clauses: [{ signal: 'idle', seconds: 1 }] } }), null);
  assert.equal(parseAutomationRule({ ...base, action: { type: 'applyProfile', params: { profileKey: 'root-mode' } } }), null);
  assert.equal(parseAutomationRule({ ...base, conditions: { op: 'and', clauses: [{ signal: 'shell', command: 'id' }] } }), null);
});

test('automation snapshot bounds context and removes malformed rules', () => {
  const validRule = {
    id: 'rule-valid',
    name: 'Valid',
    conditions: { op: 'and', clauses: [{ signal: 'idle', seconds: 60 }] },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  };
  const snapshot = parseAutomationSnapshot({
    enabled: true,
    activeRuleId: '../bad',
    currentProfile: 'balanced',
    rules: [validRule, { ...validRule, id: '../bad' }],
    context: {
      onBattery: true,
      batteryPercent: 45,
      runningApps: Array.from({ length: 150 }, (_, index) => `app-${index}`),
    },
    evaluation: {
      primary: {
        fired: true,
        reason: 'idle 60s',
        action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
      },
    },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.rules.length, 1);
  assert.equal(snapshot.activeRuleId, null);
  assert.equal(snapshot.context.runningApps.length, 100);
  assert.equal(snapshot.evaluationPrimary?.wouldFire, true);
  assert.equal(parseAutomationSnapshot(null), null);
});

test('automation restore and mutation success must be explicit', () => {
  assert.equal(automationActionSucceeded({ success: true }), true);
  assert.equal(automationActionSucceeded({ success: false }), false);
  assert.equal(automationActionSucceeded({}), false);
  assert.equal(automationActionSucceeded(null), false);
});
