// Task 7: the globalSearch IPC channel.
//
// The renderer is sandboxed, so search results reach it as plain data across a
// structured-clone boundary. That boundary is the risk this file covers: rows
// carry a `data` bag whose contents vary by category, and anything in there
// that will not clone takes the whole channel down rather than one row.

import assert from 'node:assert/strict';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import type { IpcMainInvokeEvent } from 'electron';
import { register, type SearchDependencies } from '../branches/gui/ipc/search.js';
import { asSearchQuery } from '../branches/shared/ipc-validators/search.js';
import { ipcError, safeIpc } from '../branches/shared/ipc-validators/core.js';
import type { SearchIndex } from '../branches/shared/ui/search-index.js';
import type { SearchGroup } from '../branches/shared/ui/search-index.js';

// Just enough of ipcMain to capture the handler and call it.
function fakeIpcMain() {
  type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    handle(channel: string, fn: Handler): void { handlers.set(channel, fn); },
    invoke: async (channel: string, ...args: unknown[]): Promise<Record<string, unknown>> => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`No handler registered for ${channel}`);
      // The registered listeners never touch the event, so the fake dispatches
      // with a null event via the dynamic Reflect.apply overload rather than
      // fabricating a full IpcMainInvokeEvent double.
      const result: unknown = await Reflect.apply(handler, undefined, [null, ...args]);
      if (typeof result !== 'object' || result === null || Array.isArray(result)) {
        throw new Error(`Handler ${channel} returned a non-object response`);
      }
      return Object.fromEntries(Object.entries(result));
    },
  };
}

function deps(index: SearchIndex): SearchDependencies {
  return {
    getDefaultSearchIndex: async () => index,
    asSearchQuery,
    safeIpc,
    ipcError,
  };
}

const GROUPS: SearchGroup[] = [{
  category: 'Kernel',
  bestScore: 23,
  truncated: false,
  hidden: 0,
  results: [{
    score: 23,
    positions: [0, 1, 2],
    item: {
      id: 'i2c_designware.disable_runtime_pm',
      title: 'i2c_designware.disable_runtime_pm',
      subtitle: 'Disable I2C runtime power management',
      keywords: null,
      category: 'Kernel',
      data: { paramKey: 'i2c_designware.disable_runtime_pm', navActionId: 'nav.kernelParams' }
    }
  }]
}];

function registered(groups: Awaited<ReturnType<SearchIndex['search']>>['groups'], total = 1) {
  const ipcMain = fakeIpcMain();
  register(ipcMain, deps({
    search: async () => ({ groups, total }),
    invalidate: () => {},
  }));
  return ipcMain;
}

test('a search crosses as grouped rows carrying the action that opens them', async () => {
  const result = await registered(GROUPS).invoke('globalSearch', 'i2c');

  assert.equal(result.success, true);
  const groups = result.groups;
  assert.ok(Array.isArray(groups));
  assert.equal(groups[0].category, 'Kernel');
  const item = groups[0].results[0].item;
  assert.equal(item.title, 'i2c_designware.disable_runtime_pm');
  assert.equal(item.actionId, 'nav.kernelParams',
    'without this the renderer has a row it cannot do anything with');
});

test('the payload survives structured clone, which is the actual IPC boundary', async () => {
  // The bug this guards: a provider attaches something unclonable to `data` —
  // a function, a class instance, an AbortSignal — and every search fails with
  // "An object could not be cloned", not just that row. Asserting on the shape
  // by hand would not have caught it; only cloning does.
  const hostile = structuredClone(GROUPS);
  const hostileData = hostile[0]?.results[0]?.item.data;
  assert.ok(hostileData);
  Object.assign(hostileData, { onSelect: () => 'not cloneable' });
  const result = await registered(hostile).invoke('globalSearch', 'i2c');

  const { port1 } = new MessageChannel();
  assert.doesNotThrow(() => port1.postMessage(result),
    'the payload must be cloneable or the channel dies, not just the row');
});

test('an empty query is a valid search, not a rejected one', async () => {
  // "" means "list everything" — the palette sends it on open. A validator
  // that checked falsiness rather than null would refuse it.
  const result = await registered(GROUPS).invoke('globalSearch', '');
  assert.equal(result.success, true);
});

test('a non-string or oversized query is refused rather than handed to the matcher', async () => {
  // The matcher's cost scales with query length times row count, and this is
  // the one place a caller picks the length.
  const ipcMain = registered(GROUPS);

  assert.equal((await ipcMain.invoke('globalSearch', { evil: true })).success, false);
  assert.equal((await ipcMain.invoke('globalSearch', null)).success, false);
  assert.equal((await ipcMain.invoke('globalSearch', 'x'.repeat(5000))).success, false);
  assert.equal((await ipcMain.invoke('globalSearch', 'x'.repeat(64))).success, true,
    'a plausible query must still get through');
});
