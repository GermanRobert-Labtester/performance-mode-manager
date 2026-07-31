// Safety & trust orchestrator.

import settingsTransaction from './settings-transaction.js';
import rollbackService from './rollback-service.js';
import auditJournal from './audit-journal.js';
import timeLimitedProfiles from './time-limited-profiles.js';
import watchdogRollback from './watchdog-rollback.js';
import { simulateProfile, simulateFixes } from './profile-simulation.js';
import { previewTransaction, previewCommandsForFix } from './command-preview.js';
import { classifyFixRisk, classifyProfileRisk, riskSummary } from './risk-classification.js';
import { capturePreChangeSnapshot } from './pre-change-snapshot.js';
import { recoverInterruptedTransactions } from './startup-recovery.js';
import { PROFILES } from '../tuning/core-profiles.js';
import { isJsonObject } from '../safe-json.js';
import type { FixDescriptor } from '../apply-fix.js';
import type { SettingsTransactionEngine } from './settings-transaction.js';
import type { RollbackService } from './rollback-service.js';
import type { AuditJournal } from './audit-journal.js';
import type { TimeLimitedProfileService } from './time-limited-profiles.js';
import type { WatchdogRollbackService } from './watchdog-rollback.js';

type TransactionService = Pick<SettingsTransactionEngine,
  'begin' | 'commit' | 'abort' | 'list' | 'getOpen' | 'db'>;
type RollbackCoordinator = Pick<RollbackService,
  'captureKnownGood' | 'rollbackOneClick' | 'listRollbackTargets'>;
type TimedProfileCoordinator = Pick<TimeLimitedProfileService,
  'applyWithTimeLimit' | 'getActive' | 'cancelActive' | 'startupResume'>;
type WatchdogCoordinator = Pick<WatchdogRollbackService,
  'start' | 'stop' | 'heartbeat' | 'setRollbackSnapshotId'>;

export interface SafetyServiceDeps {
  readonly transactions?: TransactionService;
  readonly rollback?: RollbackCoordinator;
  readonly journal?: AuditJournal;
  readonly timedProfiles?: TimedProfileCoordinator;
  readonly watchdog?: WatchdogCoordinator;
}

export class SafetyService {
  transactions: TransactionService;
  rollback: RollbackCoordinator;
  journal: AuditJournal;
  timedProfiles: TimedProfileCoordinator;
  watchdog: WatchdogCoordinator;

  constructor({
    transactions = settingsTransaction,
    rollback = rollbackService,
    journal = auditJournal,
    timedProfiles = timeLimitedProfiles,
    watchdog = watchdogRollback,
  }: SafetyServiceDeps = {}) {
    this.transactions = transactions;
    this.rollback = rollback;
    this.journal = journal;
    this.timedProfiles = timedProfiles;
    this.watchdog = watchdog;
  }

  async startup() {
    const recovery = await recoverInterruptedTransactions(this.transactions, { journal: this.journal });
    // M-01: resume or expire-revert any timed profile left by a previous run.
    const timed = await this.timedProfiles.startupResume();
    this.watchdog.start();
    return { ...recovery, timed };
  }

  shutdown(): void {
    this.watchdog.stop();
    // Leave the timed-profile disk journal so startup can resume/expire-revert.
    // Clearing timers only — never drop the user's "auto-revert" promise.
    this.timedProfiles.cancelActive({ clearPersist: false });
  }

  heartbeat(): void {
    this.watchdog.heartbeat();
  }

  async previewFix(fix: FixDescriptor) {
    const commands = previewCommandsForFix(fix.params
      ? { type: fix.type, params: fix.params }
      : { type: fix.type });
    const risk = classifyFixRisk(fix);
    return { fix, commands, risk, riskSummary: riskSummary(risk) };
  }

  async previewTransaction(fixes: unknown) {
    const list = Array.isArray(fixes) ? fixes : [];
    const preview = previewTransaction(list);
    const risks = list.map((f: unknown) => ({
      type: isJsonObject(f) && typeof f.type === 'string' ? f.type : 'unknown',
      risk: classifyFixRisk(f),
      summary: riskSummary(classifyFixRisk(f)),
    }));
    return { ...(preview as object), risks };
  }

  async simulateProfile(profileKey: string) {
    return simulateProfile(profileKey);
  }

  async simulateFixes(fixes: unknown) {
    return simulateFixes(fixes);
  }

  async beginTransaction(opts: Parameters<SettingsTransactionEngine['begin']>[0]) {
    const snap = await this.rollback.captureKnownGood(`pre-${opts?.label ?? 'txn'}`);
    this.watchdog.setRollbackSnapshotId(snap?.id ?? null);
    return this.transactions.begin(opts);
  }

  async commitTransaction(id: string, opts?: Parameters<SettingsTransactionEngine['commit']>[1]) {
    return this.transactions.commit(id, opts);
  }

  async abortTransaction(id: string) {
    return this.transactions.abort(id);
  }

  async rollbackOneClick(opts?: Parameters<RollbackService['rollbackOneClick']>[0]) {
    return this.rollback.rollbackOneClick(opts);
  }

  async captureSnapshot(label?: string) {
    return capturePreChangeSnapshot(label === undefined ? {} : { label });
  }

  async applyTimedProfile(profileKey: string, minutes: number) {
    const snap = await this.rollback.captureKnownGood(`pre-timed-${profileKey}`);
    this.watchdog.setRollbackSnapshotId(snap?.id ?? null);
    return this.timedProfiles.applyWithTimeLimit(profileKey, minutes);
  }

  getTimedProfileStatus() {
    return this.timedProfiles.getActive();
  }

  cancelTimedProfile(): { success: true } {
    // Explicit cancel abandons auto-revert (user keeps the profile) and clears
    // the disk journal so startup will not later expire-revert it.
    this.timedProfiles.cancelActive({ clearPersist: true });
    return { success: true };
  }

  async journalList(opts?: Parameters<AuditJournal['list']>[0]) {
    return this.journal.list(opts);
  }

  async journalVerify() {
    return this.journal.verifyChain();
  }

  async listTransactions(opts?: Parameters<SettingsTransactionEngine['list']>[0]) {
    return this.transactions.list(opts);
  }

  classifyProfile(profileKey: string): { risk: unknown; summary: unknown } {
    const profile = PROFILES[profileKey];
    if (!profile) return { risk: 'potentially_destabilizing', summary: 'Unknown profile' };
    const risk = classifyProfileRisk(profile, profileKey);
    return { risk, summary: riskSummary(risk) };
  }
}

export default new SafetyService();
