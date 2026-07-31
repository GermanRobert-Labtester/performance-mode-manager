import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import {
  evaluateClause,
  evaluateConditions,
  evaluateAutomationRules,
  dryRunRule,
} from '../branches/shared/profiles-automation/condition-evaluator.js';
import { normalizeRule, readRules, writeRules } from '../branches/shared/profiles-automation/rule-store.js';
import { DEFAULT_AUTOMATION_RULES } from '../branches/shared/profiles-automation/default-presets.js';
import { ProfilesAutomationService } from '../branches/shared/profiles-automation/profiles-automation-service.js';
import type { AutomationContext } from '../branches/shared/profiles-automation/condition-types.js';
import {
  evaluateAutomation,
  DEFAULT_RULES,
} from '../branches/shared/optimization-loop/automation-engine.js';

const baseContext: AutomationContext = {
  hour: 10,
  dayOfWeek: 2,
  onBattery: true,
  onAc: false,
  batteryPercent: 25,
  cpuTempC: 82,
  idleSeconds: 900,
  screenState: 'locked',
  networkState: 'metered',
  runningApps: ['steam', 'firefox'],
};

test('condition evaluator matches compound battery AND temperature rule', () => {
  const rule = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'compound-battery-hot');
  assert.ok(rule);
  const result = evaluateConditions(rule.conditions, baseContext);
  assert.equal(result.matched, true);
  assert.ok(result.reasons.length >= 2);
});

test('time-based work hours rule matches weekday morning on AC', () => {
  const rule = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'schedule-work-hours');
  const ctx = { ...baseContext, onBattery: false, onAc: true, hour: 11, dayOfWeek: 3 };
  const fired = evaluateAutomationRules([rule], ctx);
  assert.ok(fired.primary);
  assert.equal(fired.primary.action.params.profileKey, 'balanced');
});

test('battery percentage tiers fire progressively', () => {
  const below30 = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'battery-below-30');
  const below15 = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'battery-below-15');
  assert.ok(below30 && below15);
  const ctx25 = { ...baseContext, batteryPercent: 25, onBattery: true };
  assert.equal(evaluateClause(below30.conditions.clauses[0], ctx25).matched, true);
  assert.equal(evaluateClause(below15.conditions.clauses[0], ctx25).matched, false);
  const ctx12 = { ...baseContext, batteryPercent: 12, onBattery: true };
  assert.equal(evaluateClause(below15.conditions.clauses[0], ctx12).matched, true);
});

test('app launch trigger detects steam and IDE executables', () => {
  const steam = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'app-steam');
  const ide = DEFAULT_AUTOMATION_RULES.find(r => r.id === 'app-ide');
  assert.ok(steam && ide);
  assert.equal(dryRunRule(steam, baseContext).wouldFire, true);
  const noSteam = { ...baseContext, runningApps: ['code', 'firefox'] };
  assert.equal(dryRunRule(steam, noSteam).wouldFire, false);
  assert.equal(dryRunRule({ ...ide, enabled: true }, noSteam).wouldFire, true);
});

test('screen, idle, and network signals evaluate independently', () => {
  assert.equal(evaluateClause({ signal: 'idle', seconds: 600 }, baseContext).matched, true);
  assert.equal(evaluateClause({ signal: 'screen', state: 'locked' }, baseContext).matched, true);
  assert.equal(evaluateClause({ signal: 'network', state: 'metered' }, baseContext).matched, true);
  assert.equal(evaluateClause({ signal: 'network', state: 'ethernet' }, baseContext).matched, false);
});

test('rule store normalizes and persists automation rules', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-auto-'));
  const file = path.join(dir, 'rules.json');
  const rule = normalizeRule({
    id: 'custom-test',
    name: 'Battery hot',
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'power_source', source: 'battery' },
        { signal: 'temperature', aboveC: 80 },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  });
  assert.ok(rule);
  await writeRules([rule], file);
  const loaded = await readRules(file);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, 'custom-test');
});

test('automation service restores profile after app exit', async () => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-automation-state-'));
  const applied: string[] = [];
  const service = new ProfilesAutomationService({
    stateFile: path.join(stateDir, 'state.json'),
    pollMs: 60_000,
    monitorService: {
      getSystemStats: async () => ({ temp: 50 }),
      getExtendedStats: async () => ({ battery: { status: 'Discharging', capacity: 80 } }),
      getProcesses: async () => [{ name: 'steam' }],
    },
    desktopReader: {
      read: async () => ({ idleSeconds: 0, screenState: 'on', networkState: 'wifi' }),
    },
    tuningService: {
      getCurrentProfileKey: () => applied.at(-1) ?? 'balanced',
      applyProfile: async (_profile, key) => {
        applied.push(key);
        return { success: true };
      },
    },
  });
  service.rules = [{
    id: 'app-steam-test',
    name: 'Steam',
    enabled: true,
    priority: 90,
    restoreOnExit: true,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'app_running', executables: ['steam'] }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-performance' } },
  }];
  service.state = {
    enabled: true,
    activeRuleId: null,
    restoreStack: [],
    appRestoreStack: ['balanced'],
    activeAppRules: { 'app-steam-test': true },
    lastAppliedAt: null,
    lastContext: null,
  };

  service.monitor.getProcesses = async () => [];
  await service.handleAppExitRestoration({
    runningApps: [],
    onBattery: true,
    batteryPercent: 80,
  });
  assert.equal(applied.at(-1), 'balanced');
});

test('legacy automation engine remains compatible', () => {
  const hot = evaluateAutomation(DEFAULT_RULES, { cpuTempC: 92 });
  assert.ok(hot.fired.some(f => f.rule.id === 'thermal-throttle'));
  const battery = evaluateAutomation(DEFAULT_RULES, { onBattery: true });
  assert.ok(battery.fired.some(f => f.rule.id === 'battery-saver'));
});
