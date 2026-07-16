// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screens for QOL + verification stack features.

import undoService from '../../shared/qol/undo-service.js';
import { exportSession } from '../../shared/qol/session-export.js';
import { runWizardSteps, isWizardComplete, loadWizardResult } from '../../shared/qol/first-run-wizard.js';
import { listNamedProfiles, resolveNamedProfile } from '../../shared/qol/named-profiles.js';
import { formatTooltip, searchGlossary } from '../../shared/qol/glossary.js';
import { suggestCommunityOptimisations } from '../../shared/qol/hardware-similarity.js';
import systemSnapshots from '../../shared/snapshots/system-snapshot-service.js';
import { diffSnapshots, renderDiffMarkdown } from '../../shared/snapshots/snapshot-diff-service.js';
import { matchPlaybooks } from '../../shared/recovery/playbook-library.js';

export const showQolStackMixin = {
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
    if (result.drifted) {
      this.showWarning(result.error);
      const force = (await this.ask('Undo anyway, discarding that change? (y/N): '))?.toLowerCase();
      if (force === 'y') {
        const forced = await undoService.undoLast({ force: true });
        if (forced.success) this.showSuccess(`Reverted ${forced.entry}`);
        else this.showError(forced.error ?? 'Undo failed');
      }
      await this.pause();
      return;
    }
    this.showError(result.error ?? 'Nothing to undo');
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
    if (result.drifted) {
      this.showWarning(result.error);
      const force = (await this.ask('Redo anyway, discarding that change? (y/N): '))?.toLowerCase();
      if (force === 'y') {
        const forced = await undoService.redoLast({ force: true });
        if (forced.success) this.showSuccess(`Re-applied ${forced.entry}`);
        else this.showError(forced.error ?? 'Redo failed');
      }
      await this.pause();
      return;
    }
    this.showError(result.error ?? 'Nothing to redo');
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
      console.log(`  ${i + 1}. [${r.verificationBadge}] ${r.actionType} → ${r.target} (${r.outcome})`);
      if (r.verification?.summary) console.log(`     ${r.verification.summary}`);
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
    const workload = await this.ask('Workload (laptop/desktop/audio/server) [laptop]: ') || 'laptop';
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

  async exportSessionReport() {
    const fmt = (await this.ask('Format (markdown/json/html) [markdown]: ') || 'markdown').toLowerCase();
    const { content, format } = await exportSession(fmt);
    const fs = await import('fs/promises');
    const os = await import('os');
    const path = await import('path');
    const out = path.join(os.homedir(), 'Downloads', `pmm-session-${Date.now()}.${format === 'html' ? 'html' : format === 'json' ? 'json' : 'md'}`);
    await fs.writeFile(out, content);
    this.showSuccess(`Exported to ${out}`);
    await this.pause();
  },

  async profileQuickSwitch() {
    const profiles = listNamedProfiles();
    profiles.forEach((p, i) => console.log(`  ${i + 1}. ${p.icon} ${p.label}`));
    const pick = parseInt(await this.ask('Profile number: '), 10) - 1;
    const named = profiles[pick];
    if (!named) {
      this.showError('Invalid profile');
      await this.pause();
      return;
    }
    const resolved = resolveNamedProfile(named.id);
    if (!resolved) {
      this.showError('Profile resolution failed');
      await this.pause();
      return;
    }
    await this.applyProfile(resolved.profileKey);
    this.showSuccess(`Applied ${named.label} (${resolved.profileKey})`);
    await this.pause();
  },

  async showGlossary() {
    const q = await this.ask('Glossary search (or key like vm.swappiness): ');
    const hits = q.includes('.') ? [formatTooltip(q)] : searchGlossary(q).map(e => formatTooltip(e.key));
    hits.forEach(h => {
      if (!h.available) console.log(`No entry for ${q}`);
      else console.log('\n' + h.text);
    });
    await this.pause();
  },

  async showHardwareSimilarity() {
    const { similar, suggestions, fingerprint } = suggestCommunityOptimisations();
    console.log('\n' + similar.summary);
    console.log(`Fingerprint: ${fingerprint.fingerprint}`);
    suggestions.forEach(s => console.log(`  • ${s.message}`));
    await this.pause();
  },

  async showRecoveryPlaybooks() {
    const signals = (await this.ask('Signals (comma-separated): ') || '').split(',').map(s => s.trim()).filter(Boolean);
    const books = matchPlaybooks(signals);
    if (!books.length) {
      console.log('No playbooks matched.');
    } else {
      books.forEach(pb => {
        console.log(`\n📘 ${pb.title} (${pb.id})`);
        pb.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.action}${s.text ? `: ${s.text}` : ''}`));
      });
    }
    await this.pause();
  },
};

export default showQolStackMixin;