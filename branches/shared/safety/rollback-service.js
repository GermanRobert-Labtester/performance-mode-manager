// One-click rollback to the previous known-good configuration.

import configSnapshots from '../tuning/config-snapshot-service.js';
import undoService from '../qol/undo-service.js';
import { restorePreChangeSnapshot } from './pre-change-snapshot.js';
import auditJournal from './audit-journal.js';
import crypto from 'crypto';

export class RollbackService {
  constructor({
    snapshots = configSnapshots,
    undo = undoService,
    journal = auditJournal,
  } = {}) {
    this.snapshots = snapshots;
    this.undo = undo;
    this.journal = journal;
    this._lastKnownGood = null;
  }

  async captureKnownGood(label = 'known-good') {
    const snap = await this.snapshots.captureState(label);
    this._lastKnownGood = snap;
    return snap;
  }

  async listRollbackTargets() {
    const [configSnaps, undoHistory] = await Promise.all([
      this.snapshots.listSnapshots(),
      this.undo.history({ limit: 10 }),
    ]);
    const undoable = undoHistory.filter(r =>
      r.outcome === 'success' && !r.rollbackApplied && r.preSnapshot != null
    );
    return {
      configSnapshots: configSnaps,
      undoableActions: undoable,
      lastKnownGood: this._lastKnownGood,
    };
  }

  /**
   * One-click rollback — prefers explicit snapshot id, else last config snapshot, else undo.
   */
  async rollbackOneClick({ snapshotId = null, force = false } = {}) {
    let result;
    let method = 'none';

    if (snapshotId) {
      result = await this.snapshots.rollbackSnapshot(snapshotId);
      method = 'config_snapshot';
    } else {
      const snaps = await this.snapshots.listSnapshots();
      if (snaps.length) {
        result = await this.snapshots.rollbackSnapshot(snaps[0].id);
        method = 'latest_config_snapshot';
      } else {
        result = await this.undo.undoLast({ force });
        method = 'undo_last';
      }
    }

    const outcome = result?.success !== false;
    await this.journal.append({
      kind: 'rollback.one_click',
      method,
      snapshotId: snapshotId ?? result?.snapshotId ?? null,
      success: outcome,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(result ?? {})).digest('hex'),
    });

    return { success: outcome, method, ...result };
  }

  async rollbackPreChangeSnapshot(snapshot) {
    const result = await restorePreChangeSnapshot(snapshot);
    await this.journal.append({
      kind: 'rollback.pre_change',
      snapshotId: snapshot?.id ?? null,
      success: result.success,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(result)).digest('hex'),
    });
    return result;
  }
}

export default new RollbackService();