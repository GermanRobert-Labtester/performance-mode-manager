#!/usr/bin/env node
// Typed emergency recovery console — minimal break-glass TUI (stderr only).

import readline from 'readline';
import { pathToFileURL } from 'node:url';
import actionLog from '../audit/action-log-service.js';
import { parsePreActionSnapshot, restoreFromPreSnapshot } from '../verification/pre-action-snapshot.js';
import { RealKernelInterface, type KernelInterface } from '../testing/kernel-interface.js';

function printMenu(entries: Awaited<ReturnType<typeof actionLog.undoableEntries>>): void {
  process.stderr.write('\n=== Codex Emergency Recovery ===\n');
  entries.forEach((e, i) => {
    process.stderr.write(`  ${i + 1}. [${e.verificationBadge}] ${e.actionType} → ${e.target} (${new Date(e.timestamp).toISOString()})\n`);
  });
  process.stderr.write('\nEnter number to revert (or q to quit): ');
}

function selectEntry(
  entries: Awaited<ReturnType<typeof actionLog.undoableEntries>>,
  choice: string,
) {
  if (choice === 'q' || choice === '') return null;
  const idx = Number(choice) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= entries.length) {
    process.stderr.write('Invalid selection.\n');
    return null;
  }
  return entries[idx] ?? null;
}

export async function runEmergencyRecover({
  limit = 20,
  kernel = new RealKernelInterface(),
}: { readonly limit?: number; readonly kernel?: KernelInterface } = {}) {
  const entries = await actionLog.undoableEntries({ limit });
  if (!entries.length) {
    process.stderr.write('No undoable actions in log.\n');
    return { reverted: 0 };
  }

  printMenu(entries);
  const entry = selectEntry(entries, await readLine());
  if (!entry) return { reverted: 0 };

  const snapshot = parsePreActionSnapshot(entry.preSnapshot);
  if (!snapshot) {
    process.stderr.write('Selected action has no valid recovery snapshot.\n');
    return { reverted: 0 };
  }
  const rollback = await restoreFromPreSnapshot(snapshot, kernel);
  if (!rollback.success) {
    process.stderr.write(
      `Restore incomplete (${rollback.restored.length}/${rollback.expected}); failed: ${rollback.failed.join(', ') || 'none'}\n`,
    );
    return { reverted: 0, entry: entry.id, rollback };
  }
  await actionLog.update(entry.id, { rollbackApplied: true, outcome: 'reverted' });
  process.stderr.write(`Reverted ${entry.actionType} — restored ${rollback.restored.length} values.\n`);
  return { reverted: 1, entry: entry.id, rollback };
}

function readLine(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise<string>(resolve => {
    rl.question('', answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/** True only when this module is the process entrypoint (never on import). */
function isDirectEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (isDirectEntrypoint()) {
  runEmergencyRecover().then(r => process.exit(r.reverted ? 0 : 1)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(2);
  });
}

export default runEmergencyRecover;
