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

export class SafetyService {
  constructor({
    transactions = settingsTransaction,
    rollback = rollbackService,
    journal = auditJournal,
    timedProfiles = timeLimitedProfiles,
    watchdog = watchdogRollback,
  } = {}) {
    this.transactions = transactions;
    this.rollback = rollback;
    this.journal = journal;
    this.timedProfiles = timedProfiles;
    this.watchdog = watchdog;
  }

  async startup() {
    const recovery = await recoverInterruptedTransactions(this.transactions, { journal: this.journal });
    this.watchdog.start();
    return recovery;
  }

  shutdown() {
    this.watchdog.stop();
    this.timedProfiles.cancelActive();
  }

  heartbeat() {
    this.watchdog.heartbeat();
  }

  async previewFix(fix) {
    const commands = previewCommandsForFix(fix);
    const risk = classifyFixRisk(fix);
    return { fix, commands, risk, riskSummary: riskSummary(risk) };
  }

  async previewTransaction(fixes) {
    const preview = previewTransaction(fixes);
    const risks = (fixes ?? []).map(f => ({
      type: f.type,
      risk: classifyFixRisk(f),
      summary: riskSummary(classifyFixRisk(f)),
    }));
    return { ...preview, risks };
  }

  async simulateProfile(profileKey) {
    return simulateProfile(profileKey);
  }

  async simulateFixes(fixes) {
    return simulateFixes(fixes);
  }

  async beginTransaction(opts) {
    const snap = await this.rollback.captureKnownGood(`pre-${opts?.label ?? 'txn'}`);
    this.watchdog.setRollbackSnapshotId(snap?.id ?? null);
    return this.transactions.begin(opts);
  }

  async commitTransaction(id, opts) {
    return this.transactions.commit(id, opts);
  }

  async abortTransaction(id) {
    return this.transactions.abort(id);
  }

  async rollbackOneClick(opts) {
    return this.rollback.rollbackOneClick(opts);
  }

  async captureSnapshot(label) {
    return capturePreChangeSnapshot({ label });
  }

  async applyTimedProfile(profileKey, minutes) {
    const snap = await this.rollback.captureKnownGood(`pre-timed-${profileKey}`);
    this.watchdog.setRollbackSnapshotId(snap?.id ?? null);
    return this.timedProfiles.applyWithTimeLimit(profileKey, minutes);
  }

  getTimedProfileStatus() {
    return this.timedProfiles.getActive();
  }

  cancelTimedProfile() {
    this.timedProfiles.cancelActive();
    return { success: true };
  }

  async journalList(opts) {
    return this.journal.list(opts);
  }

  async journalVerify() {
    return this.journal.verifyChain();
  }

  async listTransactions(opts) {
    return this.transactions.list(opts);
  }

  classifyProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) return { risk: 'potentially_destabilizing', summary: 'Unknown profile' };
    const risk = classifyProfileRisk(profile, profileKey);
    return { risk, summary: riskSummary(risk) };
  }
}

export default new SafetyService();