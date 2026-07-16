// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
}

test('notifications group duplicates, queue bounded work, and honor DND', async () => {
  globalThis.localStorage = storage();
  const { NotificationManager } = await import('../branches/gui/notifications.js');
  const manager = new NotificationManager();
  manager.updateButton = () => {};
  manager.drain = () => {};

  manager.notify('Repeated event', 'info');
  manager.notify('Repeated event', 'info');
  assert.equal(manager.history.length, 1);
  assert.equal(manager.history[0].count, 2);
  assert.equal(manager.queue.length, 1);

  manager.queue = [];
  manager.preferences.doNotDisturb = true;
  manager.notify('Quiet event', 'error');
  assert.equal(manager.history.length, 2);
  assert.equal(manager.queue.length, 0);
});

test('resolveGroup clears pending dismiss timers', async () => {
  globalThis.localStorage = storage();
  const { NotificationManager } = await import('../branches/gui/notifications.js');
  const manager = new NotificationManager();
  const item = {
    id: 1,
    groupKey: 'retry-later',
    timer: setTimeout(() => {}, 10_000),
    element: { remove() {} }
  };
  manager.visible.push(item);

  manager.resolveGroup('retry-later');
  assert.equal(manager.visible.length, 0);
  assert.equal(item.timer, null);
});

test('notification history is capped', async () => {
  globalThis.localStorage = storage();
  const { NotificationManager } = await import('../branches/gui/notifications.js');
  const manager = new NotificationManager();
  manager.updateButton = () => {};
  manager.drain = () => {};
  for (let index = 0; index < 120; index += 1) manager.notify(`event-${index}`);
  assert.equal(manager.history.length, 100);
});
