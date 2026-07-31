// One-click rollback to the previous known-good configuration.

import configSnapshots from '../tuning/config-snapshot-service.js';
import undoService from '../qol/undo-service.js';
import { restorePreChangeSnapshot, type PreChangeSnapshot, type RestoreResult } from './pre-change-snapshot.js';
import auditJournal from './audit-journal.js';
import crypto from 'crypto';
import type { AuditJournal } from './audit-journal.js';
import type { ConfigSnapshot } from '../tuning/config-snapshot-service.js';
import { isExplicitSuccess } from '../outcome.js';

interface SnapshotResult {
  success: boolean;
  snapshotId?: string;
  error?: string;
  warnings?: readonly string[];
}

interface RollbackTargets {
  configSnapshots: Array<Pick<ConfigSnapshot, 'id' | 'label' | 'capturedAt' | 'profileKey'>>;
  undoableActions: unknown[];
  lastKnownGood: unknown;
}

interface RollbackResult extends SnapshotResult {
  method?: string;
}

export interface RollbackOneClickOptions {
  readonly snapshotId?: string | null;
  readonly force?: boolean;
}

export class RollbackService {
  snapshots: {
    captureState: (label: string) => Promise<ConfigSnapshot>;
    listSnapshots: () => Promise<Array<Pick<ConfigSnapshot, 'id' | 'label' | 'capturedAt' | 'profileKey'>>>;
    rollbackSnapshot: (id: string) => Promise<SnapshotResult>;
  };
  undo: { history: (options: { limit: number }) => Promise<unknown[]>; undoLast: (options: { force: boolean }) => Promise<SnapshotResult> };
  journal: AuditJournal;
  _lastKnownGood: ConfigSnapshot | null;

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

  async captureKnownGood(label = 'known-good'): Promise<ConfigSnapshot> {
    const snap = await this.snapshots.captureState(label);
    this._lastKnownGood = snap;
    return snap;
  }

  async listRollbackTargets(): Promise<RollbackTargets> {
    const [configSnaps, undoHistory] = await Promise.all([
      this.snapshots.listSnapshots(),
      this.undo.history({ limit: 10 }),
    ]);
    const undoable = (undoHistory as Array<Record<string, unknown>>).filter((r) =>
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
  async rollbackOneClick(
    { snapshotId = null, force = false }: RollbackOneClickOptions = {},
  ): Promise<RollbackResult> {
    let result: SnapshotResult | null = null;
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

    // Fail closed: missing/partial results are not success.
    const outcome = isExplicitSuccess(result);
    await this.journal.append({
      kind: 'rollback.one_click',
      method,
      snapshotId: snapshotId ?? result?.snapshotId ?? null,
      success: outcome,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(result ?? {})).digest('hex'),
    });

    return {
      success: outcome,
      method,
      snapshotId: result?.snapshotId,
      error: outcome ? undefined : (result?.error ?? 'Rollback did not report success'),
      warnings: result?.warnings,
    };
  }

  async rollbackPreChangeSnapshot(snapshot: PreChangeSnapshot | null | undefined): Promise<RestoreResult> {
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
