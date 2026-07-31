import assert from 'node:assert/strict';
import test from 'node:test';
import { AppState } from '../branches/gui/app-state.js';
import { updateHtml } from '../branches/gui/gui-dom.js';

function memoryStorage(initial: Readonly<Record<string, string>> = {}) {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string): string | null => values.get(key) ?? null,
    setItem: (key: string, value: string): void => { values.set(key, value); },
    value: (key: string): string | undefined => values.get(key)
  };
}

test('AppState batches updates and notifies selector subscribers once', () => {
  const store = new AppState({ count: 0, label: 'idle' }, { storage: null });
  const changes: unknown[][] = [];
  store.subscribe(state => state.count, (value, previous) => changes.push([previous, value]));
  store.batch(() => {
    store.set({ count: 1 });
    store.set(state => ({ count: state.count + 1 }));
    store.set({ label: 'ready' });
  });
  assert.deepEqual(store.get(), { count: 2, label: 'ready' });
  assert.deepEqual(changes, [[0, 2]]);
});

test('AppState persists only allow-listed state', () => {
  const storage = memoryStorage({ state: JSON.stringify({ processView: 'cpu', secret: 'injected' }) });
  const store = new AppState({ processView: 'cpu', secret: 'no' }, {
    storage,
    persistKey: 'state',
    persist: ['processView']
  });
  assert.equal(store.get().secret, 'no');
  store.set({ processView: 'ram', secret: 'still-no' });
  const persisted = storage.value('state');
  assert.ok(persisted);
  assert.deepEqual(JSON.parse(persisted), { processView: 'ram' });
});

test('AppState unsubscribe and destroy clear listeners', () => {
  const store = new AppState({ count: 0 }, { storage: null });
  let calls = 0;
  const unsubscribe = store.subscribe(state => state.count, () => { calls += 1; });
  store.set({ count: 1 });
  assert.equal(calls, 1);
  unsubscribe();
  store.set({ count: 2 });
  assert.equal(calls, 1);
  const unsubscribe2 = store.subscribe(state => state.count, () => { calls += 1; });
  store.destroy();
  unsubscribe2();
  store.set({ count: 3 });
  assert.equal(calls, 1);
  assert.equal(store.get().count, 2);
});

test('updateHtml skips unchanged DOM writes', () => {
  let writes = 0;
  let value = '';
  const element = {
    get innerHTML() { return value; },
    set innerHTML(html) { writes += 1; value = html; }
  };
  assert.equal(updateHtml(element, '<p>same</p>'), true);
  assert.equal(updateHtml(element, '<p>same</p>'), false);
  assert.equal(updateHtml(element, '<p>changed</p>'), true);
  assert.equal(writes, 2);
});

test('updateHtml blocks unsafe script and handler markup', () => {
  let writes = 0;
  const element = {
    set innerHTML(_html: string) { writes += 1; }
  };
  assert.equal(updateHtml(element, '<script>alert(1)</script>'), false);
  assert.equal(updateHtml(element, '<div onclick="evil()">x</div>'), false);
  assert.equal(writes, 0);
});
