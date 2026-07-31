import assert from 'node:assert/strict';
import test from 'node:test';

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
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
  manager.drain = () => {};
  manager.notify('Retry later', 'info', { groupKey: 'retry-later' });
  const item = manager.queue.shift();
  assert.ok(item);
  item.timer = setTimeout(() => {}, 10_000);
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

test('persisted history advances the next notification id instead of reusing it', async () => {
  const persisted = storage();
  persisted.setItem('notificationHistory', JSON.stringify([{
    id: 42,
    message: 'Earlier event',
    type: 'info',
    timestamp: Date.now() - 60_000,
    groupKey: 'earlier',
    count: 1,
  }]));
  globalThis.localStorage = persisted;
  const { NotificationManager } = await import('../branches/gui/notifications.js');
  const manager = new NotificationManager();
  manager.updateButton = () => {};
  manager.drain = () => {};

  assert.equal(manager.notify('New event'), 43);
});
