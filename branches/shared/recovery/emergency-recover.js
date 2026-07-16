#!/usr/bin/env node
// Emergency recovery console — minimal break-glass TUI (stderr only).

import readline from 'readline';
import actionLog from '../audit/action-log-service.js';
import { restoreFromPreSnapshot } from '../verification/pre-action-snapshot.js';
import { RealKernelInterface } from '../testing/kernel-interface.js';

export async function runEmergencyRecover({ limit = 20, kernel = new RealKernelInterface() } = {}) {
  const entries = await actionLog.undoableEntries({ limit });
  if (!entries.length) {
    process.stderr.write('No undoable actions in log.\n');
    return { reverted: 0 };
  }

  process.stderr.write('\n=== Codex Emergency Recovery ===\n');
  entries.forEach((e, i) => {
    process.stderr.write(`  ${i + 1}. [${e.verificationBadge}] ${e.actionType} → ${e.target} (${new Date(e.timestamp).toISOString()})\n`);
  });
  process.stderr.write('\nEnter number to revert (or q to quit): ');

  const choice = await readLine();
  if (choice === 'q' || choice === '') return { reverted: 0 };
  const idx = Number(choice) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= entries.length) {
    process.stderr.write('Invalid selection.\n');
    return { reverted: 0 };
  }

  const entry = entries[idx];
  const rollback = await restoreFromPreSnapshot(entry.preSnapshot, kernel);
  await actionLog.update(entry.id, { rollbackApplied: true, outcome: 'reverted' });
  process.stderr.write(`Reverted ${entry.actionType} — restored ${rollback.restored.length} values.\n`);
  return { reverted: 1, entry: entry.id, rollback };
}

function readLine() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise(resolve => {
    rl.question('', answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

const isMain = process.argv[1]?.includes('emergency-recover');
if (isMain || process.argv.includes('--recover')) {
  runEmergencyRecover().then(r => process.exit(r.reverted ? 0 : 1)).catch(e => {
    process.stderr.write(`${e?.message ?? e}\n`);
    process.exit(2);
  });
}

export default runEmergencyRecover;