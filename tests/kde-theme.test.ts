// Covers the main-process half of KDE colour-scheme sync: locating
// kdeglobals, reading it defensively, debouncing KDE's multi-write update,
// and validating the payload before it crosses IPC into a style attribute.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { kdeGlobalsPath, readKdeTheme, createKdeThemeSource } from '../branches/shared/ui/kde-theme-source.js';
import type { KdeTheme } from '../branches/shared/ui/kde-colors.js';
import { asKdeTheme } from '../branches/shared/ipc-validators/theme.js';

const BREEZE_DARK = `[Colors:View]
BackgroundNormal=27,29,30
BackgroundAlternate=35,38,39
ForegroundNormal=239,240,241
DecorationFocus=61,174,233

[General]
ColorScheme=BreezeDark
`;

const BREEZE_LIGHT = `[Colors:View]
BackgroundNormal=252,252,252
BackgroundAlternate=239,240,241
ForegroundNormal=35,38,41
DecorationFocus=61,174,233

[General]
ColorScheme=BreezeLight
`;

// Must await `fn` before the finally: without it the directory is removed
// while the async body is still mid-read, and every "returns null" case
// below passes for the wrong reason.
async function withTempDir(fn: (dir: string) => Promise<unknown>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pmm-kde-'));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// --- Locating kdeglobals ---------------------------------------------------

test('kdeGlobalsPath honours XDG_CONFIG_HOME over the default ~/.config', () => {
  const resolved = kdeGlobalsPath({ env: { XDG_CONFIG_HOME: '/xdg/conf' }, home: '/home/u' });
  assert.equal(resolved, '/xdg/conf/kdeglobals');
});

test('kdeGlobalsPath falls back to ~/.config when XDG_CONFIG_HOME is unset', () => {
  assert.equal(kdeGlobalsPath({ env: {}, home: '/home/u' }), '/home/u/.config/kdeglobals');
});

test('kdeGlobalsPath ignores a relative or traversing XDG_CONFIG_HOME', () => {
  // The spec requires XDG_CONFIG_HOME be an absolute path; anything else is
  // ignored rather than joined, so a stray value cannot redirect the read.
  assert.equal(kdeGlobalsPath({ env: { XDG_CONFIG_HOME: 'conf' }, home: '/home/u' }), '/home/u/.config/kdeglobals');
  assert.equal(kdeGlobalsPath({ env: { XDG_CONFIG_HOME: '/a/../../etc' }, home: '/home/u' }), '/home/u/.config/kdeglobals');
  assert.equal(kdeGlobalsPath({ env: { XDG_CONFIG_HOME: '/a\0b' }, home: '/home/u' }), '/home/u/.config/kdeglobals');
});

// --- Reading ---------------------------------------------------------------

test('readKdeTheme parses a real kdeglobals body', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const theme = await readKdeTheme({ fsPromises, filePath });
    assert.ok(theme);
    assert.equal(theme.dark, true);
    assert.equal(theme.tokens['bg-primary'], '#1b1d1e');
    assert.equal(theme.tokens.primary, '#3daee9');
  });
});

test('readKdeTheme returns null on a missing file rather than throwing', async () => {
  await withTempDir(async (dir) => {
    const theme = await readKdeTheme({ fsPromises, filePath: path.join(dir, 'absent') });
    assert.equal(theme, null);
  });
});

test('readKdeTheme returns null for a directory in place of the file', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    mkdirSync(filePath);
    assert.equal(await readKdeTheme({ fsPromises, filePath }), null);
  });
});

test('readKdeTheme refuses an implausibly large kdeglobals', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    // A real kdeglobals is a few KB. Something megabyte-sized is not a
    // colour scheme, and must not be read into memory to find that out.
    writeFileSync(filePath, BREEZE_DARK + 'x'.repeat(1024 * 1024));
    assert.equal(await readKdeTheme({ fsPromises, filePath }), null);
  });
});

test('readKdeTheme returns null for a garbage body without throwing', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, Buffer.from([0x00, 0xff, 0xfe, 0x42, 0x00]));
    assert.equal(await readKdeTheme({ fsPromises, filePath }), null);
  });
});

// --- Watching --------------------------------------------------------------

test('a colour-scheme change is delivered to onChange', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const seen: KdeTheme[] = [];
    const source = createKdeThemeSource({
      fs, fsPromises, filePath, debounceMs: 10, onChange: theme => seen.push(theme)
    });
    source.start();
    try {
      writeFileSync(filePath, BREEZE_LIGHT);
      await settle(120);
      assert.equal(seen.length, 1);
      assert.equal(seen[0].dark, false, 'switching to Breeze Light must report a light background');
    } finally {
      source.stop();
    }
  });
});

test('KDE\'s burst of rewrites collapses into a single onChange', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const seen: KdeTheme[] = [];
    const source = createKdeThemeSource({
      fs, fsPromises, filePath, debounceMs: 40, onChange: theme => seen.push(theme)
    });
    source.start();
    try {
      // KDE rewrites kdeglobals once per settings module touching it. Every
      // write must not restyle the window; only the settled result counts.
      for (let i = 0; i < 5; i += 1) {
        writeFileSync(filePath, BREEZE_LIGHT);
        await settle(5);
      }
      await settle(150);
      assert.equal(seen.length, 1, `expected one settled update, got ${seen.length}`);
      assert.equal(seen[0].dark, false);
    } finally {
      source.stop();
    }
  });
});

test('an atomic rename-replace still delivers the new scheme', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const seen: KdeTheme[] = [];
    const source = createKdeThemeSource({
      fs, fsPromises, filePath, debounceMs: 10, onChange: theme => seen.push(theme)
    });
    source.start();
    try {
      // KDE writes kdeglobals.lock/tmp then renames over the original. A
      // watch bound to the old inode goes deaf here; watching the directory
      // is what keeps this case working.
      const staging = path.join(dir, 'kdeglobals.tmp');
      writeFileSync(staging, BREEZE_LIGHT);
      fs.renameSync(staging, filePath);
      await settle(120);
      assert.equal(seen.length, 1, 'a rename-replace must be observed like an in-place write');
      assert.equal(seen[0].dark, false);
    } finally {
      source.stop();
    }
  });
});

test('an unparseable rewrite is ignored rather than pushed', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const seen: KdeTheme[] = [];
    const source = createKdeThemeSource({
      fs, fsPromises, filePath, debounceMs: 10, onChange: theme => seen.push(theme)
    });
    source.start();
    try {
      writeFileSync(filePath, 'not an ini file at all');
      await settle(120);
      assert.deepEqual(seen, [], 'a broken desktop config must leave the current theme alone');
    } finally {
      source.stop();
    }
  });
});

test('start() on a machine with no KDE config does not throw', async () => {
  await withTempDir(async (dir) => {
    const source = createKdeThemeSource({
      fs, fsPromises, filePath: path.join(dir, 'nowhere', 'kdeglobals'), debounceMs: 10, onChange: () => {}
    });
    // GNOME/headless boxes have no kdeglobals; that is an ordinary outcome.
    assert.doesNotThrow(() => source.start());
    source.stop();
  });
});

test('stop() silences further updates', async () => {
  await withTempDir(async (dir) => {
    const filePath = path.join(dir, 'kdeglobals');
    writeFileSync(filePath, BREEZE_DARK);
    const seen: KdeTheme[] = [];
    const source = createKdeThemeSource({
      fs, fsPromises, filePath, debounceMs: 10, onChange: theme => seen.push(theme)
    });
    source.start();
    source.stop();
    writeFileSync(filePath, BREEZE_LIGHT);
    await settle(120);
    assert.deepEqual(seen, []);
  });
});

// --- Payload validation ----------------------------------------------------

test('asKdeTheme accepts a well-formed payload', () => {
  const theme = asKdeTheme({ dark: true, tokens: { 'bg-primary': '#1b1d1e', primary: '#3daee9' } });
  assert.deepEqual(theme, { dark: true, tokens: { 'bg-primary': '#1b1d1e', primary: '#3daee9' } });
});

test('asKdeTheme drops tokens outside the semantic allowlist', () => {
  const theme = asKdeTheme({
    dark: true,
    tokens: { 'bg-primary': '#1b1d1e', 'made-up': '#ffffff' }
  });
  assert.ok(theme);
  assert.deepEqual(Object.keys(theme.tokens), ['bg-primary']);
});

test('asKdeTheme rejects a token value that is not a literal hex colour', () => {
  // These values are interpolated into a style attribute. Anything that is
  // not #rrggbb — a var() reference, a url(), a trailing declaration — has
  // no business reaching CSS.
  for (const bad of ['red', 'var(--x)', 'url(http://x)', '#fff', '#1b1d1e;color:red', '#1b1d1g', '']) {
    const theme = asKdeTheme({ dark: true, tokens: { 'bg-primary': '#000000', primary: bad } });
    assert.ok(theme);
    assert.equal(theme.tokens.primary, undefined, `"${bad}" must not survive validation`);
  }
});

test('asKdeTheme rejects a payload with no usable background', () => {
  assert.equal(asKdeTheme({ dark: true, tokens: { primary: '#3daee9' } }), null);
  assert.equal(asKdeTheme({ dark: true, tokens: {} }), null);
});

test('asKdeTheme rejects malformed payload shapes', () => {
  for (const bad of [null, undefined, 'theme', 42, [], { dark: true }, { tokens: {} }, { dark: 'yes', tokens: { 'bg-primary': '#000000' } }]) {
    assert.equal(asKdeTheme(bad), null);
  }
});

test('asKdeTheme ignores a prototype-pollution attempt in tokens', () => {
  const theme = asKdeTheme(JSON.parse('{"dark":true,"tokens":{"bg-primary":"#000000","__proto__":{"polluted":true}}}'));
  assert.ok(theme);
  assert.deepEqual(Object.keys(theme.tokens), ['bg-primary']);
  assert.equal(Object.hasOwn({}, 'polluted'), false);
});
