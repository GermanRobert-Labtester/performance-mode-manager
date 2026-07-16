// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// Guards the hand-maintained IPC channel lists against drift. A renderer that
// invokes a channel with no main handler hangs forever; a handler with no
// invoker is dead code. These three lists (preload allowlist, preload bridge
// methods, main handlers) must agree.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const ipcDir = new URL('../branches/gui/ipc/', import.meta.url);
const ipcFiles = readdirSync(ipcDir).filter(f => f.endsWith('.js')).map(file => readFileSync(new URL(file, ipcDir), 'utf8'));
const main = ipcFiles.join('\n');
const preload = readFileSync(new URL('../branches/gui/preload.cjs', import.meta.url), 'utf8');
// Push channels are sent from main.js itself rather than the ipc/ modules,
// which only host request/response handlers.
const mainProcess = readFileSync(new URL('../branches/gui/main.js', import.meta.url), 'utf8');

function matchAllGroup(source, regex) {
  return new Set([...source.matchAll(regex)].map(m => m[1]));
}

// Handlers: every ipcMain.handle('x') plus the channels registered by the
// MONITOR_METHODS loop.
const handled = matchAllGroup(main, /ipcMain\.handle\('([^']+)'/g);
const monitorArray = /const MONITOR_METHODS = \[([^\]]+)\]/.exec(main);
if (monitorArray) {
  for (const name of monitorArray[1].matchAll(/'([^']+)'/g)) handled.add(name[1]);
}

// Preload: the ALLOWED_CHANNELS allowlist and the invoke('x') bridge methods.
const allowlistBlock = /const ALLOWED_CHANNELS = new Set\(\[([\s\S]*?)\]\)/.exec(preload);
assert.ok(allowlistBlock, 'ALLOWED_CHANNELS should be present in preload.cjs');
const allowed = matchAllGroup(allowlistBlock[1], /'([^']+)'/g);
const invoked = matchAllGroup(preload, /\binvoke\('([^']+)'/g);

test('every channel the renderer invokes has a main-process handler', () => {
  const missing = [...invoked].filter(ch => !handled.has(ch));
  assert.deepEqual(missing, [], `preload invokes channels with no handler: ${missing.join(', ')}`);
});

test('every main-process handler is reachable from the preload bridge', () => {
  const orphan = [...handled].filter(ch => !invoked.has(ch));
  assert.deepEqual(orphan, [], `main handlers never invoked from preload: ${orphan.join(', ')}`);
});

test('every invoked channel is present in the preload ALLOWED_CHANNELS allowlist', () => {
  const notAllowed = [...invoked].filter(ch => !allowed.has(ch));
  assert.deepEqual(notAllowed, [], `channels invoked but not allowlisted: ${notAllowed.join(', ')}`);
});

test('the preload allowlist has no stale entries', () => {
  const stale = [...allowed].filter(ch => !invoked.has(ch));
  assert.deepEqual(stale, [], `allowlisted channels never invoked: ${stale.join(', ')}`);
});

// --- Push channels ---------------------------------------------------------
// The mirror image of invoke: main sends, the renderer listens. These are a
// separate namespace on purpose. ALLOWED_CHANNELS gates ipcRenderer.invoke
// only, so a push channel listed there would be dead weight — and would trip
// the stale-entry test above.

const sent = matchAllGroup(mainProcess, /webContents\.send\('([^']+)'/g);
const listened = matchAllGroup(preload, /ipcRenderer\.on\('([^']+)'/g);

test('every push channel the preload listens for is sent by main', () => {
  const deaf = [...listened].filter(ch => !sent.has(ch));
  assert.deepEqual(deaf, [], `preload listens for channels main never sends: ${deaf.join(', ')}`);
});

test('every push channel main sends reaches a preload listener', () => {
  const unheard = [...sent].filter(ch => !listened.has(ch));
  assert.deepEqual(unheard, [], `main sends channels nothing listens for: ${unheard.join(', ')}`);
});

test('push channels stay out of the invoke allowlist', () => {
  const confused = [...sent].filter(ch => allowed.has(ch));
  assert.deepEqual(confused, [], `push channels must not be in ALLOWED_CHANNELS: ${confused.join(', ')}`);
});

test('every push listener returns an unsubscribe function', () => {
  // A listener with no way off ipcRenderer leaks across view teardown, and
  // the renderer already destroys every view it constructs.
  for (const channel of listened) {
    const bridge = new RegExp(`ipcRenderer\\.on\\('${channel}'[\\s\\S]{0,200}?removeListener\\('${channel}'`);
    assert.match(preload, bridge, `the ${channel} bridge must remove its own listener`);
  }
});

test('push bridges never hand the raw IpcRendererEvent to the renderer', () => {
  // The event carries a `sender` handle back into main; forwarding it would
  // undo the contextBridge boundary.
  const listeners = [...preload.matchAll(/ipcRenderer\.on\('[^']+',\s*([\s\S]{0,120}?)\)\s*;/g)];
  for (const [, body] of listeners) {
    assert.doesNotMatch(body, /callback\(\s*(?:event|_event)\b/, 'forward payload fields, never the event');
  }
});
