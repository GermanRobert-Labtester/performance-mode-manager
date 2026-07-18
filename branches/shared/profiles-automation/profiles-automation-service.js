// Profiles & automation orchestrator — schedules, triggers, app restore.

import monitor from '../monitoring/monitor-service.js';
import tuning from '../tuning/tuning-service.js';
import { PROFILES } from '../tuning/core-profiles.js';
import collectAutomationContext from './context-collector.js';
import desktopStateReader from './desktop-state-reader.js';
import {
  evaluateAutomationRules, dryRunRule, evaluateConditions,
} from './condition-evaluator.js';
import {
  readRules, writeRules, readState, writeState, DEFAULT_AUTOMATION_RULES, normalizeRule,
} from './rule-store.js';
import { describeClause } from './condition-types.js';

const POLL_MS = 5000;

function profileKeyFromAction(action) {
  const key = action?.params?.profileKey;
  return typeof key === 'string' ? key : null;
}

function ruleUsesAppSignal(rule) {
  const clauses = rule?.conditions?.clauses ?? [];
  return clauses.some(c => c.signal === 'app_running');
}

export class ProfilesAutomationService {
  constructor({
    monitorService = monitor,
    tuningService = tuning,
    desktopReader = desktopStateReader,
    pollMs = POLL_MS,
  } = {}) {
    this.monitor = monitorService;
    this.tuning = tuningService;
    this.desktopReader = desktopReader;
    this.pollMs = pollMs;
    this.timer = null;
    this.rules = [];
    this.state = {
      enabled: true,
      activeRuleId: null,
      restoreStack: [],
      appRestoreStack: [],
      activeAppRules: {},
      lastAppliedAt: null,
      lastContext: null,
    };
    this.lastEvaluation = null;
    this.started = false;
  }

  async load() {
    this.rules = await readRules();
    this.state = await readState();
    return { rules: this.rules, state: this.state };
  }

  async saveRules(rules) {
    this.rules = await writeRules(rules);
    return this.rules;
  }

  async setEnabled(enabled) {
    this.state.enabled = enabled !== false;
    await writeState(this.state);
    if (this.state.enabled) this.start();
    else this.stop();
    return { enabled: this.state.enabled };
  }

  async getSnapshot() {
    const context = await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    const evaluation = evaluateAutomationRules(this.rules, context);
    return {
      enabled: this.state.enabled,
      started: this.started,
      rules: this.rules,
      context,
      evaluation,
      activeRuleId: this.state.activeRuleId,
      restoreStack: [...this.state.restoreStack],
      appRestoreStack: [...this.state.appRestoreStack],
      currentProfile: this.tuning.getCurrentProfileKey?.() ?? null,
      lastAppliedAt: this.state.lastAppliedAt,
    };
  }

  async previewRule(ruleOrId, contextOverride = null) {
    const rule = typeof ruleOrId === 'string'
      ? this.rules.find(r => r.id === ruleOrId)
      : ruleOrId;
    if (!rule) return { error: 'Rule not found' };
    const context = contextOverride ?? await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    return dryRunRule(rule, context);
  }

  async previewAll(contextOverride = null) {
    const context = contextOverride ?? await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    return {
      context,
      rules: this.rules.map(rule => dryRunRule(rule, context)),
      evaluation: evaluateAutomationRules(this.rules, context),
    };
  }

  async evaluateConditions(conditions, contextOverride = null) {
    const context = contextOverride ?? await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    return { context, result: evaluateConditions(conditions, context) };
  }

  async upsertRule(rule) {
    const normalized = normalizeRule(rule, { existingId: rule?.id ?? null });
    if (!normalized) return null;
    const next = [...this.rules.filter(r => r.id !== normalized.id), normalized];
    this.rules = await writeRules(next);
    return normalized;
  }

  async removeRule(ruleId) {
    await writeRules(this.rules.filter(r => r.id !== ruleId));
    await this.load();
    return { removed: ruleId };
  }

  async resetToDefaults() {
    await writeRules(DEFAULT_AUTOMATION_RULES.map(r => ({ ...r })));
    await this.load();
    return this.rules;
  }

  async applyProfileKey(profileKey, { ruleId = null, reason = 'automation' } = {}) {
    const profile = PROFILES[profileKey];
    if (!profile) return { success: false, error: `Unknown profile: ${profileKey}` };
    const current = this.tuning.getCurrentProfileKey?.() ?? null;
    if (current && current !== profileKey) {
      this.state.restoreStack.push(current);
      if (this.state.restoreStack.length > 8) this.state.restoreStack.shift();
    }
    const result = await this.tuning.applyProfile(profile, profileKey);
    if (result?.success !== false) {
      this.state.activeRuleId = ruleId;
      this.state.lastAppliedAt = Date.now();
      await writeState(this.state);
    }
    return { ...result, profileKey, reason, ruleId };
  }

  async restorePreviousProfile() {
    const previous = this.state.restoreStack.pop()
      ?? this.state.appRestoreStack.pop()
      ?? null;
    if (!previous) return { success: false, error: 'Nothing to restore' };
    const profile = PROFILES[previous];
    if (!profile) return { success: false, error: `Unknown profile: ${previous}` };
    const result = await this.tuning.applyProfile(profile, previous);
    if (result?.success !== false) {
      this.state.activeRuleId = null;
      await writeState(this.state);
    }
    return { ...result, profileKey: previous };
  }

  async tick() {
    if (!this.state.enabled) return { skipped: true, reason: 'disabled' };
    const context = await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    this.state.lastContext = {
      hour: context.hour,
      onBattery: context.onBattery,
      batteryPercent: context.batteryPercent,
      cpuTempC: context.cpuTempC,
      idleSeconds: context.idleSeconds,
      screenState: context.screenState,
      networkState: context.networkState,
      runningApps: context.runningApps?.slice(0, 12) ?? [],
    };
    const evaluation = evaluateAutomationRules(this.rules, context);
    this.lastEvaluation = evaluation;

    await this.handleAppExitRestoration(context);

    const primary = evaluation.primary;
    if (!primary) {
      await writeState(this.state);
      return { fired: false, context, evaluation };
    }

    const rule = primary.rule;
    const profileKey = profileKeyFromAction(primary.action);
    if (!profileKey) {
      await writeState(this.state);
      return { fired: false, context, evaluation, error: 'No profile in action' };
    }

    const current = this.tuning.getCurrentProfileKey?.() ?? null;
    if (current === profileKey && this.state.activeRuleId === rule.id) {
      await writeState(this.state);
      return { fired: true, unchanged: true, ruleId: rule.id, profileKey, context };
    }

    if (rule.restoreOnExit && ruleUsesAppSignal(rule)) {
      if (!this.state.appRestoreStack.length && current) {
        this.state.appRestoreStack.push(current);
      }
      this.state.activeAppRules[rule.id] = true;
    }

    const applied = await this.applyProfileKey(profileKey, {
      ruleId: rule.id,
      reason: primary.reason,
    });
    await writeState(this.state);
    return {
      fired: true,
      ruleId: rule.id,
      profileKey,
      reason: primary.reason,
      applied,
      context,
      evaluation,
    };
  }

  async handleAppExitRestoration(context) {
    const appRules = this.rules.filter(r => r.restoreOnExit && r.enabled !== false && ruleUsesAppSignal(r));
    if (!appRules.length) return;
    const apps = new Set((context.runningApps ?? []).map(a => String(a).toLowerCase()));
    let restored = false;
    for (const rule of appRules) {
      const wasActive = this.state.activeAppRules[rule.id];
      const executables = rule.conditions?.clauses
        ?.filter(c => c.signal === 'app_running')
        ?.flatMap(c => c.executables ?? (c.executable ? [c.executable] : []))
        ?? [];
      const running = executables.some(e => apps.has(String(e).toLowerCase()));
      if (wasActive && !running) {
        delete this.state.activeAppRules[rule.id];
        const previous = this.state.appRestoreStack.pop();
        if (previous) {
          const profile = PROFILES[previous];
          if (profile) {
            await this.tuning.applyProfile(profile, previous);
            this.state.activeRuleId = null;
            restored = true;
          }
        }
      } else if (running) {
        this.state.activeAppRules[rule.id] = true;
      }
    }
    if (restored) await writeState(this.state);
  }

  start() {
    if (this.timer) return;
    this.started = true;
    this.tick().catch(() => {});
    this.timer = setInterval(() => {
      this.tick().catch(() => {});
    }, this.pollMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.started = false;
  }

  async startup() {
    await this.load();
    if (this.state.enabled) this.start();
    return { enabled: this.state.enabled, rules: this.rules.length };
  }

  shutdown() {
    this.stop();
  }

  describeRule(rule) {
    const clauses = rule?.conditions?.clauses ?? [];
    return {
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled !== false,
      priority: rule.priority ?? 50,
      profileKey: profileKeyFromAction(rule.action),
      restoreOnExit: rule.restoreOnExit === true,
      op: rule.conditions?.op ?? 'and',
      clauses: clauses.map(describeClause),
    };
  }
}

export default new ProfilesAutomationService();