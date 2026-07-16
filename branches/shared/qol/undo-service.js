// Persistent undo/redo stack backed by action log + config snapshots.
//
// This deliberately wraps the existing mechanisms rather than adding another:
// the action log already persists every change (so undo survives a restart for
// free), and pre-action-snapshot.js already captures the before-state and knows
// how to write it back. There is no second store here.
//
// What this layer adds is the decisions that only make sense as a stack:
//
//   - Undo refuses when the value drifted underneath it. The action log says we
//     set vm.swappiness to 10; if it now reads 35, someone changed it since, and
//     restoring 60 would silently discard their change. Refusing is the whole
//     point — a rollback that clobbers is worse than no rollback.
//   - Undo records where it undid *from*. Log entries carry a `postSnapshot`
//     field that nothing ever populated, so there was no state for a redo to
//     return to. Capturing it at undo time is what makes redo possible.
//   - Redo is cleared by any newer action. Redoing across an intervening change
//     would apply a value against a system the user never saw in that state.

import actionLog from '../audit/action-log-service.js';
import configSnapshots from '../tuning/config-snapshot-service.js';
import { restoreFromPreSnapshot } from '../verification/pre-action-snapshot.js';
import { RealKernelInterface } from '../testing/kernel-interface.js';

// The undo window. The action log holds far more than this (2000 entries), but
// that is an audit trail, not a stack — offering to undo something from three
// weeks ago is a trap, not a feature.
export const UNDO_STACK_LIMIT = 50;

// Snapshot keys that are not sysctls and cannot be read back for comparison.
// Mirrors the skips in restoreFromPreSnapshot.
const NON_SYSCTL_KEYS = new Set(['profileKey', 'epp', 'boot_time_ms', 'grub']);

function isComparableKey(key) {
  return !NON_SYSCTL_KEYS.has(key) && !key.startsWith('service:');
}

/**
 * Read the current value of every sysctl a snapshot covers.
 *
 * Unreadable keys map to null rather than throwing: a snapshot may name a
 * tunable this kernel does not have, and that is not a reason to block an undo.
 */
async function readCurrentValues(snapshot, kernel) {
  const values = {};
  for (const key of Object.keys(snapshot?.values ?? {})) {
    if (!isComparableKey(key)) continue;
    try {
      values[key] = String(await kernel.readSysctl(key));
    } catch {
      values[key] = null;
    }
  }
  return values;
}

/**
 * Has the live system moved away from `expected` since we last wrote it?
 *
 * Only keys we can both read and compare count. A key we cannot read is not
 * evidence of drift — it is just an absent tunable.
 *
 * @returns {string | null} the key that drifted, or null if nothing did
 */
function findDrift(expected, current) {
  for (const [key, value] of Object.entries(expected ?? {})) {
    if (value == null || !isComparableKey(key)) continue;
    const live = current[key];
    if (live != null && live !== String(value)) return key;
  }
  return null;
}

export class UndoService {
  constructor({ log = actionLog, snapshots = configSnapshots, kernel = new RealKernelInterface(), logWarn = () => {} } = {}) {
    this.log = log;
    this.snapshots = snapshots;
    this.kernel = kernel;
    this.logWarn = logWarn;
  }

  async history({ limit = UNDO_STACK_LIMIT } = {}) {
    try {
      return await this.log.list({ limit: Math.min(limit, UNDO_STACK_LIMIT) });
    } catch (err) {
      this.logWarn(`Undo history unavailable: ${err.message}`);
      return [];
    }
  }

  async undoLast({ force = false } = {}) {
    let undoable;
    try {
      undoable = await this.log.undoableEntries({ limit: UNDO_STACK_LIMIT });
    } catch (err) {
      // A corrupt store must not take the app down; it just means no undo.
      this.logWarn(`Undo unavailable: ${err.message}`);
      return { success: false, error: 'Nothing to undo' };
    }
    if (!undoable.length) return { success: false, error: 'Nothing to undo' };
    return this.revertEntry(undoable[0], { force });
  }

  /**
   * Restore one entry's pre-action state.
   *
   * @param {object} entry - an action log row
   * @param {{ force?: boolean }} [options] - force skips the drift check, for
   *   when the user has been shown the drift and means it anyway.
   */
  async revertEntry(entry, { force = false } = {}) {
    if (!entry?.preSnapshot) return { success: false, error: 'No pre-snapshot for entry' };

    // What the system should look like right now if nothing else touched it:
    // the values this action set.
    const current = await readCurrentValues(entry.preSnapshot, this.kernel);
    const expectedAfter = this.#expectedAfter(entry);

    if (!force) {
      const drifted = findDrift(expectedAfter, current);
      if (drifted) {
        return {
          success: false,
          error: `${drifted} changed since this action ran (expected ${expectedAfter[drifted]}, found ${current[drifted]}). Undoing would discard that change.`,
          drifted
        };
      }
    }

    const rollback = await restoreFromPreSnapshot(entry.preSnapshot, this.kernel);
    await this.log.update(entry.id, {
      rollbackApplied: true,
      outcome: 'reverted',
      // Where we undid from — the state redo returns to. Nothing else in the
      // codebase populates this field.
      postSnapshot: { capturedAt: Date.now(), values: current },
      revertedAt: Date.now()
    });
    return { success: true, entry: entry.id, rollback };
  }

  /**
   * The values this action set, keyed the same way as its pre-snapshot.
   *
   * Derived from `target`/`newValue` where possible; entries that changed
   * several tunables at once only record a single target, so the rest simply
   * are not drift-checked rather than being wrongly assumed unchanged.
   */
  #expectedAfter(entry) {
    if (entry.postSnapshot?.values) return entry.postSnapshot.values;
    if (entry.target && entry.newValue != null) return { [entry.target]: String(entry.newValue) };
    return {};
  }

  /**
   * Re-apply the most recently undone action.
   *
   * Only the newest entry is redoable, and only if nothing has happened since:
   * any successful action after the undo means the system has moved on.
   */
  async redoLast({ force = false } = {}) {
    let rows;
    try {
      rows = await this.log.list({ limit: UNDO_STACK_LIMIT });
    } catch (err) {
      this.logWarn(`Redo unavailable: ${err.message}`);
      return { success: false, error: 'Nothing to redo' };
    }

    // `list` is newest-first. The first reverted entry is the redo candidate,
    // but only if no live action sits above it.
    const candidateIndex = rows.findIndex(row => row.outcome === 'reverted' && row.postSnapshot);
    if (candidateIndex === -1) return { success: false, error: 'Nothing to redo' };
    const candidate = rows[candidateIndex];

    // Position in the log is the ordering, so anything ahead of the candidate
    // in this newest-first list happened after it. Deliberately not a
    // timestamp comparison: that would pit `entry.timestamp` against a
    // `Date.now()` taken at undo time, which only agrees by convention and
    // silently stops working the moment a caller backdates an entry.
    const newerAction = rows.slice(0, candidateIndex).some(row => row.outcome === 'success');
    if (newerAction) return { success: false, error: 'Nothing to redo (a newer action cleared the redo stack)' };

    if (!force) {
      const current = await readCurrentValues(candidate.preSnapshot, this.kernel);
      const drifted = findDrift(candidate.preSnapshot.values, current);
      if (drifted) {
        return {
          success: false,
          error: `${drifted} changed since the undo (expected ${candidate.preSnapshot.values[drifted]}, found ${current[drifted]}). Redoing would discard that change.`,
          drifted
        };
      }
    }

    // postSnapshot is the state we undid from, so restoring it is the redo.
    // restoreFromPreSnapshot is named for its usual caller but is really just
    // "write these snapshot values back".
    const rollback = await restoreFromPreSnapshot(candidate.postSnapshot, this.kernel);
    await this.log.update(candidate.id, {
      rollbackApplied: false,
      outcome: 'success',
      revertedAt: null
    });
    return { success: true, entry: candidate.id, rollback };
  }

  /** Is there anything to undo / redo right now? For enabling menu items. */
  async canUndo() {
    const undoable = await this.log.undoableEntries({ limit: 1 }).catch(() => []);
    return undoable.length > 0;
  }

  async replay(sequenceIds, { executeFn }) {
    const results = [];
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
