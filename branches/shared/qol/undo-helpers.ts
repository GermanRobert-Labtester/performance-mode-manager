// Pure helpers for the undo/redo stack.

import {
  parsePreActionSnapshot,
  type PreActionSnapshot,
  type SnapshotValue,
} from '../verification/pre-action-snapshot.js';
import type { UndoKernel, UndoLogEntry } from './undo-types.js';

const NON_SYSCTL_KEYS = new Set(['profileKey', 'epp', 'boot_time_ms', 'grub']);

export function isComparableKey(key: string): boolean {
  return !NON_SYSCTL_KEYS.has(key) && !key.startsWith('service:');
}

export async function readCurrentValues(
  snapshot: PreActionSnapshot,
  kernel: UndoKernel,
): Promise<Record<string, SnapshotValue>> {
  const values: Record<string, SnapshotValue> = {};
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

export function findDrift(
  expected: Readonly<Record<string, SnapshotValue>>,
  current: Readonly<Record<string, SnapshotValue>>,
): string | null {
  for (const [key, value] of Object.entries(expected ?? {})) {
    if (value == null || !isComparableKey(key)) continue;
    const live = current[key];
    if (live != null && live !== String(value)) return key;
  }
  return null;
}

export function expectedAfter(entry: UndoLogEntry): Record<string, SnapshotValue> {
  const postSnapshot = parsePreActionSnapshot(entry.postSnapshot);
  if (postSnapshot) return postSnapshot.values;
  if (typeof entry.target === 'string' && entry.newValue != null) {
    return { [entry.target]: String(entry.newValue) };
  }
  return {};
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
