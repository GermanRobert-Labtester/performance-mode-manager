// Guards the hand-maintained IPC channel lists against drift. A renderer that
// invokes a channel with no main handler hangs forever; a handler with no
// invoker is dead code. These four lists (preload allowlist, preload bridge
// methods, main handlers, and the renderer's INVOKE_METHOD_NAMES) must agree.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const ipcDir = new URL('../branches/gui/ipc/', import.meta.url);
const ipcFiles = readdirSync(ipcDir)
  .filter(f => /\.(?:js|ts)$/.test(f))
  .map(file => readFileSync(new URL(file, ipcDir), 'utf8'));
const main = ipcFiles.join('\n');
const preload = readFileSync(new URL('../branches/gui/preload.cts', import.meta.url), 'utf8');
// Push channels are sent from main.ts itself rather than the ipc/ modules,
// which only host request/response handlers.
const mainProcess = readFileSync(new URL('../branches/gui/main.ts', import.meta.url), 'utf8');

function matchAllGroup(source: string, regex: RegExp) {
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
const allowlistBlock = /const ALLOWED_CHANNELS(?:\s*:[^=]+)?\s*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(preload);
assert.ok(allowlistBlock, 'ALLOWED_CHANNELS should be present in preload.cts');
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

// --- Renderer bridge contract ----------------------------------------------
// renderer-api.ts keeps a fourth hand-maintained list, INVOKE_METHOD_NAMES, and
// requireRendererApi() binds every entry through requiredFunction(), which
// throws on the first name the preload does not expose. That throw happens
// during renderer start-up, so a single stale name here does not degrade one
// feature — it leaves the whole window blank. The three lists above agreed with
// each other while nothing checked this one against any of them.

const rendererApi = readFileSync(new URL('../branches/gui/renderer-api.ts', import.meta.url), 'utf8');

const invokeNamesBlock = /const INVOKE_METHOD_NAMES = \[([\s\S]*?)\] as const;/.exec(rendererApi);
assert.ok(invokeNamesBlock, 'INVOKE_METHOD_NAMES should be present in renderer-api.ts');
const rendererNames = matchAllGroup(invokeNamesBlock[1], /'([^']+)'/g);

// Top-level keys of the object handed to exposeInMainWorld('api', ...). Nested
// literals inside a bridge body sit deeper than two spaces, so anchoring the
// indent keeps this to the methods the renderer can actually reach.
const apiObjectBlock = /const api: Record<string, PreloadMethod> = \{([\s\S]*?)\n\};/.exec(preload);
assert.ok(apiObjectBlock, 'the exposed api object should be present in preload.cts');
const exposed = matchAllGroup(apiObjectBlock[1], /^ {2}(\w+):/gm);

// Names requireRendererApi() demands beyond the invoke list; same fail-closed
// path, so they need the same guard.
const REQUIRED_SUBSCRIPTIONS = ['onPsiTriggerFired', 'onSafetyRecoveryComplete'] as const;

test('every renderer invoke name is exposed by the preload bridge', () => {
  const missing = [...rendererNames].filter(name => !exposed.has(name));
  assert.deepEqual(missing, [], `requireRendererApi would throw on start-up for: ${missing.join(', ')}`);
});

test('every renderer subscription name is exposed by the preload bridge', () => {
  const missing = REQUIRED_SUBSCRIPTIONS.filter(name => !exposed.has(name));
  assert.deepEqual(missing, [], `requireRendererApi would throw on start-up for: ${missing.join(', ')}`);
});

test('every renderer invoke name reaches an allowlisted channel', () => {
  // Reaching the bridge is not enough: invoke() rejects anything outside
  // ALLOWED_CHANNELS, so an unlisted name fails on click rather than at start-up.
  const blocked = [...rendererNames].filter(name => !allowed.has(name));
  assert.deepEqual(blocked, [], `renderer methods whose channel is not allowlisted: ${blocked.join(', ')}`);
});

test('renderer-api.ts declares the subscriptions requireRendererApi binds', () => {
  // bindSubscription is called with literal names; if one is renamed in the
  // bridge without updating this test's list, the guard above goes quiet.
  for (const name of REQUIRED_SUBSCRIPTIONS) {
    assert.match(
      rendererApi,
      new RegExp(String.raw`bindSubscription\(value,\s*'${name}'\)`),
      `requireRendererApi should still bind ${name}`,
    );
  }
});
