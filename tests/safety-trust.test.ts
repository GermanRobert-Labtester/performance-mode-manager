import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import {
  classifyFixRisk,
  classifyProfileRisk,
  RISK_CLASSES,
} from '../branches/shared/safety/risk-classification.js';
import { previewCommandsForFix, previewTransaction } from '../branches/shared/safety/command-preview.js';
import { AuditJournal } from '../branches/shared/safety/audit-journal.js';
import { SettingsTransactionEngine } from '../branches/shared/safety/settings-transaction.js';
import { recoverInterruptedTransactions } from '../branches/shared/safety/startup-recovery.js';
import { simulateProfile } from '../branches/shared/safety/profile-simulation.js';
import { JsonDb } from '../branches/shared/storage/json-db.js';

test('risk classification taxonomy covers fix types', () => {
  assert.ok(RISK_CLASSES.includes('potentially_destabilizing'));
  assert.equal(classifyFixRisk({ type: 'applyKernelParam', params: {} }), 'reboot_required');
  assert.equal(classifyFixRisk({ type: 'startService', params: {} }), 'safe');
  assert.equal(classifyProfileRisk({ settings: { disableCStates: true } }), 'potentially_destabilizing');
});

test('command preview returns sanitized argv arrays', () => {
  const rows = previewCommandsForFix({ type: 'applySetting', params: { key: 'vm.swappiness', value: 10 } });
  assert.ok(rows.length >= 1);
  assert.equal(rows[0].executable, 'sysctl');
  assert.deepEqual(rows[0].args, ['-w', 'vm.swappiness=10']);
  const txn = previewTransaction([
    { type: 'applyProfile', params: { profileKey: 'balanced' } },
  ]);
  assert.equal(txn.fixCount, 1);
  assert.ok(txn.commands.length >= 1);
});

test('audit journal appends with hash chain', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-journal-'));
  const journal = new AuditJournal({ file: path.join(dir, 'journal.jsonl') });
  const a = await journal.append({ kind: 'test.a', value: 1 });
  const b = await journal.append({ kind: 'test.b', value: 2 });
  assert.ok(a.hash);
  assert.equal(b.prevHash, a.hash);
  const verify = await journal.verifyChain();
  assert.equal(verify.valid, true);
});

test('settings transaction begin captures preview and risks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-txn-'));
  const db = new JsonDb({ dir, tables: { safety_transactions: [] } });
  const journalDir = path.join(dir, 'journal');
  const journal = new AuditJournal({ file: path.join(journalDir, 'journal.jsonl') });
  const engine = new SettingsTransactionEngine({
    db,
    journal,
    applyFn: async () => ({ success: true }),
  });
  const begin = await engine.begin({
    label: 'test-txn',
    fixes: [{ type: 'applySetting', params: { key: 'swappiness', value: 30 } }],
  });
  assert.equal(begin.success, true);
  assert.ok(begin.transaction);
  assert.ok(begin.transaction.snapshot);
  assert.ok(begin.transaction.preview.commands.length >= 1);
  assert.ok(begin.transaction.risks[0].risk);
});

test('startup recovery rolls back interrupted applying transaction', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-recover-'));
  const db = new JsonDb({ dir, tables: { safety_transactions: [] } });
  const journal = new AuditJournal({ file: path.join(dir, 'journal.jsonl') });
  const engine = new SettingsTransactionEngine({ db, journal, applyFn: async () => ({ success: true }) });
  // Must satisfy transactionRow + isPreChangeSnapshot used by SettingsTransactionEngine.getOpen().
  await db.writeTable('safety_transactions', [{
    id: 'txn-1-test',
    label: 'interrupted',
    status: 'applying',
    startedAt: Date.now(),
    fixes: [],
    userConfirmed: false,
    results: [],
    risks: [],
    preview: { commands: [] },
    snapshot: {
      id: '1',
      label: 'snap',
      capturedAt: Date.now(),
      profileKey: null,
      tunables: {},
      sysctls: {},
      governors: {},
      services: [],
      cgroups: [],
      kernel: { release: 'test', cmdline: '', uname: 'Linux test x86_64' },
    },
  }]);
  const recovery = await recoverInterruptedTransactions(engine, { journal });
  assert.equal(recovery.recovered, 1);
  const rows = await db.readTable('safety_transactions');
  assert.equal(rows[0].status, 'recovered');
});

test('profile simulation returns diffs without writes', async () => {
  const monitor = {
    readSwappiness: async () => 60,
  };
  let applyCalls = 0;
  const tuning = {
    getCurrentProfileKey: () => 'balanced',
    applyProfile: () => {
      applyCalls += 1;
    },
  };
  const sim = await simulateProfile('performance', { monitor, tuning });
  assert.equal(sim.success, true);
  assert.ok(sim.settingChanges && sim.commands);
  assert.ok(sim.settingChanges.length >= 0);
  assert.ok(sim.commands.length >= 1);
  assert.equal(applyCalls, 0);
});
