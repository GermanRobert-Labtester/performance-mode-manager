// TUI screens for QOL + verification stack features.

import undoService from '../../shared/qol/undo-service.js';
import { runWizardSteps, isWizardComplete, loadWizardResult } from '../../shared/qol/first-run-wizard.js';
import systemSnapshots from '../../shared/snapshots/system-snapshot-service.js';
import { diffSnapshots, renderDiffMarkdown } from '../../shared/snapshots/snapshot-diff-service.js';
import { showQolStackMixinPart2 } from './qol-stack-part2.js';

const WIZARD_WORKLOADS = ['laptop', 'desktop', 'audio', 'server'] as const;

/** The mixin's own surface, importable by the host and by tests. */
export interface QolStackMixin {
  undoLastAction(): Promise<void>;
  redoLastAction(): Promise<void>;
  showActionHistory(): Promise<void>;
  showSnapshotDiff(): Promise<void>;
  runFirstRunWizard(): Promise<void>;
  exportSessionReport(): Promise<void>;
  profileQuickSwitch(): Promise<void>;
  showGlossary(): Promise<void>;
  showHardwareSimilarity(): Promise<void>;
  showRecoveryPlaybooks(): Promise<void>;
}

/** What the mixin needs from PerformanceModeTUI (duck-typed host). */
export interface QolStackHost extends QolStackMixin {
  ask(prompt: string): Promise<string>;
  pause(): Promise<void>;
  showSuccess(message: string): void;
  showWarning(message: string): void;
  showError(message: string): void;
  applyProfile(profileKey: string): Promise<void>;
}

const showQolStackMixinPart1: Pick<
  QolStackMixin,
  'undoLastAction' | 'redoLastAction' | 'showActionHistory' | 'showSnapshotDiff' | 'runFirstRunWizard'
> & ThisType<QolStackHost> = {
  // Bound to undo.last (Ctrl+Z). Without this the key falls through to
  // showActionHistory(), which lists everything and then asks — so "Undo Last
  // Action" opened a history screen instead of undoing anything.
  async undoLastAction() {
    const result = await undoService.undoLast();
    if (result.success) {
      this.showSuccess(`Reverted ${result.entry}`);
      await this.pause();
      return;
    }
    // Drift is a refusal worth arguing with: the value moved underneath us, so
    // undoing would discard someone else's change. Show what happened and let
    // the user insist.
    if ('drifted' in result && result.drifted) {
      this.showWarning(typeof result.error === 'string' ? result.error : 'Undo drifted');
      const force = (await this.ask('Undo anyway, discarding that change? (y/N): '))?.toLowerCase();
      if (force === 'y') {
        const forced = await undoService.undoLast({ force: true });
        if (forced.success) this.showSuccess(`Reverted ${forced.entry}`);
        else this.showError(('error' in forced && forced.error) || 'Undo failed');
      }
      await this.pause();
      return;
    }
    this.showError(('error' in result && result.error) || 'Nothing to undo');
    await this.pause();
  },

  // Bound to redo.last (Ctrl+Shift+Z).
  async redoLastAction() {
    const result = await undoService.redoLast();
    if (result.success) {
      this.showSuccess(`Re-applied ${result.entry}`);
      await this.pause();
      return;
    }
    if ('drifted' in result && result.drifted) {
      this.showWarning(typeof result.error === 'string' ? result.error : 'Redo drifted');
      const force = (await this.ask('Redo anyway, discarding that change? (y/N): '))?.toLowerCase();
      if (force === 'y') {
        const forced = await undoService.redoLast({ force: true });
        if (forced.success) this.showSuccess(`Re-applied ${forced.entry}`);
        else this.showError(('error' in forced && forced.error) || 'Redo failed');
      }
      await this.pause();
      return;
    }
    this.showError(('error' in result && result.error) || 'Nothing to redo');
    await this.pause();
  },

  async showActionHistory() {
    const rows = await undoService.history({ limit: 30 });
    console.log('\n📜 Action History (newest first)\n');
    if (!rows.length) {
      console.log('  (empty)');
      await this.pause();
      return;
    }
    rows.forEach((r, i) => {
      console.log(`  ${i + 1}. [${r.verificationBadge ?? 'unverified'}] ${r.actionType} → ${r.target} (${r.outcome})`);
      const verification: unknown = r.verification;
      const summary = typeof verification === 'object' && verification !== null
        ? Reflect.get(verification, 'summary')
        : undefined;
      if (typeof summary === 'string' && summary) console.log(`     ${summary}`);
    });
    const undo = (await this.ask('\nUndo last? (y/N): '))?.toLowerCase();
    // Delegated rather than repeated, so this path and Ctrl+Z cannot disagree
    // about what a refusal means — undoLastAction pauses on its own.
    if (undo === 'y') {
      await this.undoLastAction();
      return;
    }
    await this.pause();
  },

  async showSnapshotDiff() {
    const snaps = await systemSnapshots.list();
    if (snaps.length < 2) {
      this.showWarning('Need at least two system snapshots. Capture more from Diff mode after changes.');
      await this.pause();
      return;
    }
    snaps.slice(0, 10).forEach((s, i) => console.log(`  ${i + 1}. ${s.label} (${s.id})`));
    const a = parseInt(await this.ask('Left snapshot number: '), 10) - 1;
    const b = parseInt(await this.ask('Right snapshot number: '), 10) - 1;
    const left = snaps[a];
    const right = snaps[b];
    if (!left || !right) {
      this.showError('Invalid selection');
      await this.pause();
      return;
    }
    const fullLeft = await systemSnapshots.get(left.id);
    const fullRight = await systemSnapshots.get(right.id);
    if (!fullLeft || !fullRight) {
      this.showError('Snapshot could not be loaded');
      await this.pause();
      return;
    }
    const diff = diffSnapshots(fullLeft, fullRight);
    console.log('\n' + renderDiffMarkdown(diff));
    await this.pause();
  },

  async runFirstRunWizard() {
    if (await isWizardComplete()) {
      const prev = await loadWizardResult();
      const again = (await this.ask('Wizard already completed. Re-run? (y/N): '))?.toLowerCase();
      if (again !== 'y') {
        console.log(JSON.stringify(prev, null, 2));
        await this.pause();
        return;
      }
    }
    const workloadInput = await this.ask('Workload (laptop/desktop/audio/server) [laptop]: ') || 'laptop';
    const workload = WIZARD_WORKLOADS.find(w => w === workloadInput) ?? 'laptop';
    const risk = await this.ask('Risk (conservative/balanced/aggressive) [conservative]: ') || 'conservative';
    const result = await runWizardSteps({ workload, risk });
    console.log('\n✅ Wizard complete');
    console.log(`Recommended profile: ${result.recommendedProfile}`);
    console.log(`Baseline snapshot: ${result.baselineSnapshotId}`);
    if (result.conflicts.length) {
      console.log('Conflicts detected:', result.conflicts.map(c => c.tool).join(', '));
    }
    await this.pause();
  },
};

export const showQolStackMixin: QolStackMixin & ThisType<QolStackHost> = {
  ...showQolStackMixinPart1,
  ...showQolStackMixinPart2,
};

export default showQolStackMixin;
