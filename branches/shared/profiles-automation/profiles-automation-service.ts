// Profiles & automation orchestrator — schedules, triggers, app restore.

import monitor from '../monitoring/monitor-service.js';
import tuning from '../tuning/tuning-service.js';
import { PROFILES } from '../tuning/core-profiles.js';
import collectAutomationContext from './context-collector.js';
import type { AutomationDesktopReader, AutomationMonitor } from './context-collector.js';
import desktopStateReader from './desktop-state-reader.js';
import {
  evaluateAutomationRules, dryRunRule, evaluateConditions,
} from './condition-evaluator.js';
import {
  readRules, writeRules, readState, writeState, DEFAULT_AUTOMATION_RULES, normalizeRule,
  RULES_FILE, STATE_FILE,
} from './rule-store.js';
import { describeClause } from './condition-types.js';
import type {
  AutomationContext,
  AutomationRule,
  AutomationState,
} from './condition-types.js';
import { isJsonObject } from '../safe-json.js';
import { handleAppExitRestoration } from './app-exit-restore.js';
import { applyPrimaryRule, profileKeyFromAction } from './apply-primary-rule.js';
import type { AutomationTuning } from './profiles-automation-types.js';

export type { AutomationTuning } from './profiles-automation-types.js';

const POLL_MS = 5000;

export class ProfilesAutomationService {
  monitor: AutomationMonitor;
  tuning: AutomationTuning;
  desktopReader: AutomationDesktopReader;
  pollMs: number;
  timer: NodeJS.Timeout | null;
  rules: AutomationRule[];
  state: AutomationState;
  lastEvaluation: ReturnType<typeof evaluateAutomationRules> | null;
  started: boolean;
  /** Prevents overlapping ticks when a poll outlasts pollMs. */
  tickInFlight: boolean;
  lastTickError: string | null;
  rulesFile: string;
  stateFile: string;

  constructor({
    monitorService = monitor,
    tuningService = tuning,
    desktopReader = desktopStateReader,
    pollMs = POLL_MS,
    rulesFile = RULES_FILE,
    stateFile = STATE_FILE,
  }: {
    readonly monitorService?: AutomationMonitor;
    readonly tuningService?: AutomationTuning;
    readonly desktopReader?: AutomationDesktopReader;
    readonly pollMs?: number;
    readonly rulesFile?: string;
    readonly stateFile?: string;
  } = {}) {
    this.monitor = monitorService;
    this.tuning = tuningService;
    this.desktopReader = desktopReader;
    this.pollMs = pollMs;
    this.rulesFile = rulesFile;
    this.stateFile = stateFile;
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
    this.tickInFlight = false;
    this.lastTickError = null;
  }

  async load() {
    this.rules = await readRules(this.rulesFile);
    this.state = await readState(this.stateFile);
    return { rules: this.rules, state: this.state };
  }

  async saveRules(rules: readonly unknown[]): Promise<AutomationRule[]> {
    this.rules = await writeRules(rules, this.rulesFile);
    return this.rules;
  }

  async setEnabled(enabled: boolean) {
    this.state.enabled = enabled !== false;
    await writeState(this.state, this.stateFile);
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

  async previewRule(ruleOrId: string | unknown, contextOverride: AutomationContext | null = null) {
    const rule = typeof ruleOrId === 'string'
      ? this.rules.find(r => r.id === ruleOrId)
      : normalizeRule(ruleOrId, { existingId: isJsonObject(ruleOrId) ? ruleOrId.id : null });
    if (!rule) return { error: 'Rule not found' };
    const context = contextOverride ?? await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    return dryRunRule(rule, context);
  }

  async previewAll(contextOverride: AutomationContext | null = null) {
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

  async evaluateConditions(conditions: unknown, contextOverride: AutomationContext | null = null) {
    const context = contextOverride ?? await collectAutomationContext({
      monitor: this.monitor,
      desktopReader: this.desktopReader,
    });
    return { context, result: evaluateConditions(conditions, context) };
  }

  async upsertRule(rule: unknown) {
    const normalized = normalizeRule(rule, { existingId: isJsonObject(rule) ? rule.id : null });
    if (!normalized) return null;
    const next = [...this.rules.filter(r => r.id !== normalized.id), normalized];
    this.rules = await writeRules(next, this.rulesFile);
    return normalized;
  }

  async removeRule(ruleId: string) {
    await writeRules(this.rules.filter(r => r.id !== ruleId), this.rulesFile);
    await this.load();
    return { removed: ruleId };
  }

  async resetToDefaults() {
    await writeRules(DEFAULT_AUTOMATION_RULES.map(r => ({ ...r })), this.rulesFile);
    await this.load();
    return this.rules;
  }

  async applyProfileKey(
    profileKey: string,
    { ruleId = null, reason = 'automation' }: { readonly ruleId?: string | null; readonly reason?: string } = {},
  ) {
    const profile = PROFILES[profileKey];
    if (!profile) return { success: false, error: `Unknown profile: ${profileKey}` };
    const current = this.tuning.getCurrentProfileKey?.() ?? null;
    const result = await this.tuning.applyProfile(profile, profileKey);
    const resultRow = isJsonObject(result) ? result : {};
    // Only push restore stack / persist after an explicit success.
    if (resultRow.success === true) {
      if (current && current !== profileKey) {
        this.state.restoreStack.push(current);
        if (this.state.restoreStack.length > 8) this.state.restoreStack.shift();
      }
      this.state.activeRuleId = ruleId;
      this.state.lastAppliedAt = Date.now();
      await writeState(this.state, this.stateFile);
    }
    return { ...resultRow, success: resultRow.success === true, profileKey, reason, ruleId };
  }

  async restorePreviousProfile() {
    const previous = this.state.restoreStack.pop()
      ?? this.state.appRestoreStack.pop()
      ?? null;
    if (!previous) return { success: false, error: 'Nothing to restore' };
    const profile = PROFILES[previous];
    if (!profile) return { success: false, error: `Unknown profile: ${previous}` };
    const result = await this.tuning.applyProfile(profile, previous);
    const resultRow = isJsonObject(result) ? result : {};
    if (resultRow.success === true) {
      this.state.activeRuleId = null;
      await writeState(this.state, this.stateFile);
    } else {
      // Put the entry back so a transient failure does not drop restore history.
      this.state.restoreStack.push(previous);
    }
    return { ...resultRow, success: resultRow.success === true, profileKey: previous };
  }

  private rememberContext(context: AutomationContext): void {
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
  }

  async tick() {
    if (this.tickInFlight) return { skipped: true, reason: 'in_flight' };
    if (!this.state.enabled) return { skipped: true, reason: 'disabled' };
    this.tickInFlight = true;
    try {
      const context = await collectAutomationContext({
        monitor: this.monitor,
        desktopReader: this.desktopReader,
      });
      this.rememberContext(context);
      const evaluation = evaluateAutomationRules(this.rules, context);
      this.lastEvaluation = evaluation;

      await this.handleAppExitRestoration(context);

      const primary = evaluation.primary;
      if (!primary) {
        await writeState(this.state, this.stateFile);
        this.lastTickError = null;
        return { fired: false, context, evaluation };
      }

      return applyPrimaryRule({
        primary,
        context,
        evaluation,
        state: this.state,
        stateFile: this.stateFile,
        tuning: this.tuning,
        applyProfileKey: (key, opts) => this.applyProfileKey(key, opts),
        clearTickError: () => { this.lastTickError = null; },
      });
    } catch (error: unknown) {
      this.lastTickError = error instanceof Error ? error.message : String(error);
      return { fired: false, error: this.lastTickError };
    } finally {
      this.tickInFlight = false;
    }
  }

  async handleAppExitRestoration(context: AutomationContext): Promise<void> {
    await handleAppExitRestoration({
      rules: this.rules,
      state: this.state,
      context,
      tuning: this.tuning,
      stateFile: this.stateFile,
    });
  }

  start() {
    if (this.timer) return;
    this.started = true;
    const run = () => {
      this.tick().catch((error: unknown) => {
        this.lastTickError = error instanceof Error ? error.message : String(error);
      });
    };
    run();
    this.timer = setInterval(run, this.pollMs);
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

  describeRule(rule: AutomationRule) {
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
