// Typed persistent undo/redo stack backed by action log + config snapshots.
//
// This deliberately wraps the existing mechanisms rather than adding another:
// the action log already persists every change (so undo survives a restart for
// free), and pre-action-snapshot.js already captures the before-state and knows
// how to write it back. There is no second store here.

import actionLog from '../audit/action-log-service.js';
import configSnapshots from '../tuning/config-snapshot-service.js';
import {
  parsePreActionSnapshot,
  restoreFromPreSnapshot,
} from '../verification/pre-action-snapshot.js';
import { RealKernelInterface } from '../testing/kernel-interface.js';
import {
  errorMessage,
  expectedAfter,
  findDrift,
  readCurrentValues,
} from './undo-helpers.js';
import type { UndoKernel, UndoLog, UndoLogEntry } from './undo-types.js';

export type { UndoKernel, UndoLog, UndoLogEntry } from './undo-types.js';

export const UNDO_STACK_LIMIT = 50;

export class UndoService {
  readonly log: UndoLog;
  readonly snapshots: unknown;
  readonly kernel: UndoKernel;
  readonly logWarn: (message: string) => void;

  constructor({
    log = actionLog,
    snapshots = configSnapshots,
    kernel = new RealKernelInterface(),
    logWarn = () => {},
  }: {
    readonly log?: UndoLog;
    readonly snapshots?: unknown;
    readonly kernel?: UndoKernel;
    readonly logWarn?: (message: string) => void;
  } = {}) {
    this.log = log;
    this.snapshots = snapshots;
    this.kernel = kernel;
    this.logWarn = logWarn;
  }

  async history({ limit = UNDO_STACK_LIMIT }: { readonly limit?: number } = {}): Promise<UndoLogEntry[]> {
    try {
      return await this.log.list({ limit: Math.min(limit, UNDO_STACK_LIMIT) });
    } catch (error: unknown) {
      this.logWarn(`Undo history unavailable: ${errorMessage(error)}`);
      return [];
    }
  }

  async undoLast({ force = false }: { readonly force?: boolean } = {}) {
    let undoable: UndoLogEntry[];
    try {
      undoable = await this.log.undoableEntries({ limit: UNDO_STACK_LIMIT });
    } catch (error: unknown) {
      this.logWarn(`Undo unavailable: ${errorMessage(error)}`);
      return { success: false, error: 'Nothing to undo' };
    }
    if (!undoable.length) return { success: false, error: 'Nothing to undo' };
    return this.revertEntry(undoable[0], { force });
  }

  async revertEntry(entry: UndoLogEntry | null | undefined, { force = false }: { readonly force?: boolean } = {}) {
    const preSnapshot = parsePreActionSnapshot(entry?.preSnapshot);
    if (!entry || !preSnapshot) return { success: false, error: 'No pre-snapshot for entry' };

    const current = await readCurrentValues(preSnapshot, this.kernel);
    const expected = expectedAfter(entry);

    if (!force) {
      const drifted = findDrift(expected, current);
      if (drifted) {
        return {
          success: false,
          error: `${drifted} changed since this action ran (expected ${expected[drifted]}, found ${current[drifted]}). Undoing would discard that change.`,
          drifted,
        };
      }
    }

    const rollback = await restoreFromPreSnapshot(preSnapshot, this.kernel);
    if (!rollback.success) {
      const error = rollback.expected === 0
        ? 'Snapshot has no restorable keys'
        : `Partial restore (${rollback.restored.length}/${rollback.expected}); failed: ${rollback.failed.join(', ')}`;
      return { success: false, error, entry: entry.id, rollback };
    }
    await this.log.update(entry.id, {
      rollbackApplied: true,
      outcome: 'reverted',
      postSnapshot: { capturedAt: Date.now(), values: current },
      revertedAt: Date.now(),
    });
    return { success: true, entry: entry.id, rollback };
  }

  private async findRedoCandidate(): Promise<
    | { ok: true; candidate: UndoLogEntry }
    | { ok: false; error: string }
  > {
    let rows: UndoLogEntry[];
    try {
      rows = await this.log.list({ limit: UNDO_STACK_LIMIT });
    } catch (error: unknown) {
      this.logWarn(`Redo unavailable: ${errorMessage(error)}`);
      return { ok: false, error: 'Nothing to redo' };
    }

    const candidateIndex = rows.findIndex(
      row => row.outcome === 'reverted' && parsePreActionSnapshot(row.postSnapshot) !== null,
    );
    const candidate = candidateIndex === -1 ? null : rows[candidateIndex];
    if (!candidate) return { ok: false, error: 'Nothing to redo' };

    const newerAction = rows.slice(0, candidateIndex).some(row => row.outcome === 'success');
    if (newerAction) {
      return { ok: false, error: 'Nothing to redo (a newer action cleared the redo stack)' };
    }
    return { ok: true, candidate };
  }

  private async checkRedoDrift(candidate: UndoLogEntry) {
    const preSnapshot = parsePreActionSnapshot(candidate.preSnapshot);
    if (!preSnapshot) return { success: false as const, error: 'No pre-snapshot for entry' };
    const current = await readCurrentValues(preSnapshot, this.kernel);
    const drifted = findDrift(preSnapshot.values, current);
    if (!drifted) return null;
    return {
      success: false as const,
      error: `${drifted} changed since the undo (expected ${preSnapshot.values[drifted]}, found ${current[drifted]}). Redoing would discard that change.`,
      drifted,
    };
  }

  async redoLast({ force = false }: { readonly force?: boolean } = {}) {
    const found = await this.findRedoCandidate();
    if (!found.ok) {
      return { success: false, error: 'error' in found ? found.error : 'Nothing to redo' };
    }
    const { candidate } = found;

    if (!force) {
      const drift = await this.checkRedoDrift(candidate);
      if (drift) return drift;
    }

    const postSnapshot = parsePreActionSnapshot(candidate.postSnapshot);
    if (!postSnapshot) return { success: false, error: 'No post-snapshot for entry' };
    const rollback = await restoreFromPreSnapshot(postSnapshot, this.kernel);
    await this.log.update(candidate.id, {
      rollbackApplied: false,
      outcome: 'success',
      revertedAt: null,
    });
    return { success: true, entry: candidate.id, rollback };
  }

  async canUndo(): Promise<boolean> {
    const undoable = await this.log.undoableEntries({ limit: 1 }).catch(() => []);
    return undoable.length > 0;
  }

  async replay(
    sequenceIds: readonly string[],
    { executeFn }: { readonly executeFn?: (fix: { readonly type: string; readonly params: unknown }) => unknown | Promise<unknown> },
  ) {
    const results: unknown[] = [];
    for (const id of sequenceIds) {
      const entry = await this.log.get(id);
      if (!entry?.metadata?.executeResult) continue;
      const fix = entry.metadata?.label ? { type: entry.actionType.replace('action.', ''), params: entry.newValue } : null;
      if (!fix || !executeFn) continue;
      results.push(await executeFn(fix));
    }
    return { replayed: results.length, results };
  }
}

export default new UndoService();
