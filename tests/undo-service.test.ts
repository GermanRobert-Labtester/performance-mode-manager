// Task 6: persistent undo/redo.
//
// The service wraps the existing action log + pre-action snapshots rather than
// introducing a second snapshot mechanism, so most of what is worth testing is
// the *decisions* it makes on top of them:
//
//   - undo refuses when the value drifted underneath it (the dangerous case:
//     silently clobbering a change someone else made since)
//   - undo records where it came from, so redo has somewhere to return to
//   - redo is cleared by a new action, because redoing across an intervening
//     change would apply a value the user never asked for
//
// The log and the kernel are both faked. The point is the ordering and the
// refusals, not whether writeSysctl works.

import assert from 'node:assert/strict';
import test from 'node:test';
import { UndoService, UNDO_STACK_LIMIT, type UndoLog } from '../branches/shared/qol/undo-service.js';
import type { ActionLogInput } from '../branches/shared/audit/action-log-service.js';
import type { PreActionSnapshot } from '../branches/shared/verification/pre-action-snapshot.js';
import { showQolStackMixin } from '../branches/tui/screens/qol-stack.js';
import { ACTIONS } from '../branches/shared/ui/action-registry.js';

interface TestEntry {
  id: string;
  timestamp: number;
  actionType: string;
  target: string;
  oldValue: string;
  newValue: string;
  outcome: string;
  rollbackApplied: boolean;
  preSnapshot: PreActionSnapshot | null;
  postSnapshot: PreActionSnapshot | null;
  metadata: Record<string, unknown>;
  revertedAt?: number | null;
}

function makeEntry(overrides: Partial<TestEntry> = {}): TestEntry {
  return {
    id: 'e1',
    timestamp: 1000,
    actionType: 'action.sysctl',
    target: 'vm.swappiness',
    oldValue: '60',
    newValue: '10',
    outcome: 'success',
    rollbackApplied: false,
    preSnapshot: { capturedAt: 900, values: { 'vm.swappiness': '60' } },
    postSnapshot: null,
    metadata: {},
    ...overrides
  };
}

// A stand-in for action-log-service with the same surface the service uses.
interface TestLog extends UndoLog { rows: TestEntry[] }

function fakeLog(entries: readonly TestEntry[] = []): TestLog {
  const rows = entries.map(e => ({ ...e }));
  return {
    rows,
    async list({ limit = 100 } = {}) {
      return rows.slice(-limit).reverse(); // newest first, as the real one does
    },
    async get(id: string) {
      return rows.find(r => r.id === id) ?? null;
    },
    async update(id: string, patch: Readonly<Partial<ActionLogInput>>) {
      const row = rows.find(r => r.id === id);
      if (row) Object.assign(row, patch);
      return row ?? null;
    },
    async undoableEntries({ limit = 50 } = {}) {
      return rows.slice(-limit).reverse()
        .filter(r => r.outcome === 'success' && !r.rollbackApplied && r.preSnapshot != null);
    }
  };
}

interface TestKernel {
  store: Record<string, string>;
  writes: Array<{ key: string; value: string }>;
  readSysctl(key: string): Promise<string>;
  writeSysctl(key: string, value: unknown): Promise<void>;
}

function fakeKernel(values: Readonly<Record<string, string>> = {}): TestKernel {
  const store: Record<string, string> = { ...values };
  const writes: TestKernel['writes'] = [];
  return {
    store,
    writes,
    async readSysctl(key: string) {
      if (!(key in store)) throw new Error(`no such key ${key}`);
      return store[key] ?? '';
    },
    async writeSysctl(key: string, value: unknown) {
      store[key] = String(value);
      writes.push({ key, value: String(value) });
    }
  };
}

function firstRow(log: TestLog): TestEntry {
  const row = log.rows[0];
  if (!row) throw new Error('expected one test log row');
  return row;
}

// --- undo -------------------------------------------------------------------

test('undoLast reverts the most recent undoable entry to its pre-action value', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  const result = await service.undoLast();

  assert.equal(result.success, true);
  assert.equal(kernel.store['vm.swappiness'], '60', 'the live value must actually revert');
  assert.equal(firstRow(log).outcome, 'reverted');
  assert.equal(firstRow(log).rollbackApplied, true);
});

test('undoLast reports nothing to undo rather than throwing', async () => {
  const service = new UndoService({ log: fakeLog([]), kernel: fakeKernel() });
  const result = await service.undoLast();

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /nothing to undo/i);
});

test('undo refuses when the value drifted underneath it, and writes nothing', async () => {
  // The dangerous case. We set swappiness to 10; it now reads 35, so someone
  // else changed it since. Undoing to 60 would silently discard their change.
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '35' });
  const service = new UndoService({ log, kernel });

  const result = await service.undoLast();

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /changed since/i);
  assert.equal(kernel.store['vm.swappiness'], '35', 'the drifted value must be left alone');
  assert.deepEqual(kernel.writes, [], 'a refused undo must not write at all');
  assert.equal(firstRow(log).rollbackApplied, false, 'a refused undo must not mark the entry done');
});

test('a drifted undo can be forced, for when the user means it', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '35' });
  const service = new UndoService({ log, kernel });

  const result = await service.undoLast({ force: true });

  assert.equal(result.success, true);
  assert.equal(kernel.store['vm.swappiness'], '60');
});

test('undo records the state it undid from, so redo has a target', async () => {
  // postSnapshot is declared on every log entry but nothing populates it.
  // Capturing it here is what makes redo possible at all.
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();

  assert.deepEqual(firstRow(log).postSnapshot?.values, { 'vm.swappiness': '10' });
});

test('an entry with no pre-snapshot is refused rather than guessed at', async () => {
  const log = fakeLog([makeEntry({ preSnapshot: null })]);
  const service = new UndoService({ log, kernel: fakeKernel() });

  const result = await service.revertEntry(firstRow(log));
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /snapshot/i);
});

// --- redo -------------------------------------------------------------------

test('redoLast re-applies the value that was undone', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();
  assert.equal(kernel.store['vm.swappiness'], '60');

  const result = await service.redoLast();

  assert.equal(result.success, true);
  assert.equal(kernel.store['vm.swappiness'], '10', 'redo must restore the undone value');
  assert.equal(firstRow(log).outcome, 'success');
  assert.equal(firstRow(log).rollbackApplied, false, 'a redone entry becomes undoable again');
});

test('undo then redo then undo returns to the pre-action value', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();
  await service.redoLast();
  await service.undoLast();

  assert.equal(kernel.store['vm.swappiness'], '60', 'the cycle must be stable, not drift');
});

test('redoLast reports nothing to redo when nothing was undone', async () => {
  const log = fakeLog([makeEntry()]);
  const service = new UndoService({ log, kernel: fakeKernel({ 'vm.swappiness': '10' }) });

  const result = await service.redoLast();
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /nothing to redo/i);
});

test('a new action after an undo clears the redo stack', async () => {
  // Redoing across an intervening change would re-apply a value against a
  // system state the user never saw. Refuse instead.
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();
  // Someone applies something new afterwards.
  log.rows.push(makeEntry({ id: 'e2', timestamp: 5000, target: 'vm.dirty_ratio', newValue: '15' }));

  const result = await service.redoLast();

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /nothing to redo/i);
  assert.equal(kernel.store['vm.swappiness'], '60', 'the undone value must stay undone');
});

test('redo refuses when the value drifted since the undo', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();
  kernel.store['vm.swappiness'] = '42'; // someone else, after the undo

  const result = await service.redoLast();

  assert.equal(result.success, false);
  assert.match(result.error ?? '', /changed since/i);
  assert.equal(kernel.store['vm.swappiness'], '42');
});

test('undo walks back through several actions, newest first', async () => {
  const log = fakeLog([
    makeEntry({ id: 'a', timestamp: 1000, target: 'vm.swappiness', newValue: '10', preSnapshot: { capturedAt: 900, values: { 'vm.swappiness': '60' } } }),
    makeEntry({ id: 'b', timestamp: 2000, target: 'vm.dirty_ratio', newValue: '15', preSnapshot: { capturedAt: 1900, values: { 'vm.dirty_ratio': '20' } } })
  ]);
  const kernel = fakeKernel({ 'vm.swappiness': '10', 'vm.dirty_ratio': '15' });
  const service = new UndoService({ log, kernel });

  await service.undoLast();
  assert.equal(kernel.store['vm.dirty_ratio'], '20', 'the newest action undoes first');
  assert.equal(kernel.store['vm.swappiness'], '10', 'the older one is untouched');

  await service.undoLast();
  assert.equal(kernel.store['vm.swappiness'], '60');
});

// --- persistence and robustness --------------------------------------------

test('undo state survives a restart, because it lives in the log', async () => {
  const log = fakeLog([makeEntry()]);
  const kernel = fakeKernel({ 'vm.swappiness': '10' });

  await new UndoService({ log, kernel }).undoLast();

  // A "restart": a brand new service over the same persisted log.
  const revived = new UndoService({ log, kernel });
  const result = await revived.redoLast();

  assert.equal(result.success, true, 'redo must survive a process restart');
  assert.equal(kernel.store['vm.swappiness'], '10');
});

test('a corrupt log warns and reports nothing to undo instead of throwing', async () => {
  const warnings: string[] = [];
  const brokenLog: UndoLog = {
    async undoableEntries() { throw new Error('store is corrupt'); },
    async list() { throw new Error('store is corrupt'); },
    async get() { return null; },
    async update() { return null; },
  };
  const service = new UndoService({ log: brokenLog, kernel: fakeKernel(), logWarn: (message) => warnings.push(message) });

  const result = await service.undoLast();

  assert.equal(result.success, false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /corrupt/i);
});

test('the undo stack is capped, so the log cannot grow the window forever', async () => {
  assert.ok(Number.isInteger(UNDO_STACK_LIMIT) && UNDO_STACK_LIMIT > 0);
  const many = Array.from({ length: UNDO_STACK_LIMIT + 20 }, (_, i) =>
    makeEntry({ id: `e${i}`, timestamp: 1000 + i })
  );
  const service = new UndoService({ log: fakeLog(many), kernel: fakeKernel({ 'vm.swappiness': '10' }) });

  const history = await service.history();
  assert.ok(history.length <= UNDO_STACK_LIMIT, `history returned ${history.length}, cap is ${UNDO_STACK_LIMIT}`);
});

// --- wiring -----------------------------------------------------------------

test('the TUI undo/redo keys reach a real undo, not the history screen', () => {
  // Regression: `undo.last` is handled as `this.undoLastAction?.() ??
  // this.showActionHistory()`, and the mixin defined no undoLastAction — so
  // the action titled "Undo Last Action" opened a list and undid nothing.
  assert.equal(typeof showQolStackMixin.undoLastAction, 'function',
    'Ctrl+Z would silently fall back to showActionHistory');
  assert.equal(typeof showQolStackMixin.redoLastAction, 'function',
    'Ctrl+Shift+Z would silently fall back to showActionHistory');
});

test('redo is registered on both surfaces, next to undo', () => {
  const redo = ACTIONS.find(action => action.id === 'redo.last');
  const undo = ACTIONS.find(action => action.id === 'undo.last');

  assert.ok(redo, 'redo.last must be registered or the palette cannot offer it');
  assert.ok(undo, 'undo.last must be registered or the palette cannot offer it');
  assert.deepEqual([...redo.surfaces].sort(), ['gui', 'tui']);
  assert.equal(redo.defaultKey, 'Ctrl+Shift+Z');
  // The pair should sit together in the palette rather than drifting apart.
  assert.equal(redo.category, undo.category);
});

test('no two actions claim the same default key', () => {
  // Adding redo.last is exactly when a key collision would slip in.
  const seen = new Map();
  for (const action of ACTIONS) {
    if (!action.defaultKey) continue;
    // Scope-local keys may repeat across different scopes; global ones cannot.
    const scopeKey = `${action.scope}:${action.defaultKey}`;
    assert.ok(!seen.has(scopeKey),
      `${action.id} and ${seen.get(scopeKey)} both bind ${action.defaultKey} in scope ${action.scope}`);
    seen.set(scopeKey, action.id);
  }
});
