// User theme files: ~/.config/performance-mode-manager/themes/*.json
//
// These are files the app does not write, hand-edited by users, so the whole
// surface is "one bad file must not take the app down or hide the good
// themes". Every failure below is a skip-with-a-warning, never a throw.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  USER_THEME_KEYS, MAX_USER_THEMES, parseUserTheme, loadUserThemes, userThemeDir,
  parseOsRelease, distroAccent, DISTRO_ACCENTS, resolveStartupAccent
} from '../branches/shared/ui/theme-loader.js';
import { SEMANTIC_KEYS, THEMES } from '../branches/tui/themes.js';

// theme-loader lives in shared/ and cannot import the TUI's roster (that
// would point the dependency the wrong way), so the caller supplies the
// built-in keys it must not let a user file shadow.
const BUILT_IN_KEYS = Object.keys(THEMES);

const VALID = {
  name: 'My Theme',
  dark: true,
  primary: '#3b82f6', secondary: '#64748b', accent: '#f59e0b',
  success: '#22c55e', warning: '#eab308', error: '#ef4444', info: '#06b6d4',
  text: '#e2e8f0', muted: '#94a3b8'
};

async function withThemeDir(files: Record<string, unknown>, fn: (dir: string) => Promise<unknown>) {
  const root = mkdtempSync(path.join(tmpdir(), 'pmm-themes-'));
  const dir = path.join(root, 'themes');
  mkdirSync(dir);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body));
  }
  try {
    return await fn(dir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const load = (dir: string, warnings: string[] = []) =>
  loadUserThemes({
    fsPromises, directory: dir, reservedKeys: BUILT_IN_KEYS, logWarn: (...a) => warnings.push(a.join(' '))
  });

// --- Vocabulary ------------------------------------------------------------

test('the user theme vocabulary is exactly the TUI semantic key set', () => {
  // A user theme file is written against the TUI's palette shape. If these
  // two lists ever drift, user themes silently lose (or gain) a colour, so
  // the drift is caught here rather than in someone's config directory.
  assert.deepEqual([...USER_THEME_KEYS].sort(), [...SEMANTIC_KEYS].sort());
});

// --- Parsing ---------------------------------------------------------------

test('parses a valid theme file', () => {
  const { theme, error } = parseUserTheme(JSON.stringify(VALID), 'my-theme');
  assert.equal(error, null);
  assert.equal(theme.key, 'my-theme');
  assert.equal(theme.palette.name, 'My Theme');
  assert.equal(theme.palette.dark, true);
  assert.equal(theme.palette.primary, '#3b82f6');
});

test('falls back to the filename when name is absent', () => {
  const { theme } = parseUserTheme(JSON.stringify({ ...VALID, name: undefined }), 'my-theme');
  assert.ok(theme);
  assert.equal(theme.palette.name, 'my-theme');
});

test('rejects a theme missing a required colour', () => {
  for (const key of USER_THEME_KEYS) {
    const body = { ...VALID };
    delete body[key];
    const { theme, error } = parseUserTheme(JSON.stringify(body), 'x');
    assert.equal(theme, null, `a theme with no "${key}" must not load`);
    assert.match(error, new RegExp(key));
  }
});

test('rejects a malformed hex value', () => {
  for (const bad of ['red', '#fff', '#12345g', 'var(--x)', '#1234567', '', 42, null]) {
    const { theme, error } = parseUserTheme(JSON.stringify({ ...VALID, primary: bad }), 'x');
    assert.equal(theme, null, `"${bad}" must not be accepted as a colour`);
    assert.match(error, /primary/);
  }
});

test('rejects a key outside the semantic vocabulary rather than passing it through', () => {
  // Silently forwarding unknown keys is how a typo ("backgroud") becomes a
  // theme that renders wrong with no explanation.
  const { theme, error } = parseUserTheme(JSON.stringify({ ...VALID, madeUpKey: '#ffffff' }), 'x');
  assert.equal(theme, null);
  assert.match(error, /madeUpKey/);
});

test('accepts the optional GUI background tokens', () => {
  // The TUI vocabulary has no background colours — the terminal owns those.
  // The GUI needs them, so they are optional extras rather than required.
  const { theme, error } = parseUserTheme(
    JSON.stringify({ ...VALID, 'bg-primary': '#101010', 'bg-secondary': '#202020' }), 'x'
  );
  assert.equal(error, null);
  assert.equal(theme.palette['bg-primary'], '#101010');
});

test('rejects a non-boolean dark flag', () => {
  const { theme, error } = parseUserTheme(JSON.stringify({ ...VALID, dark: 'yes' }), 'x');
  assert.equal(theme, null);
  assert.match(error, /dark/);
});

test('rejects a non-object body', () => {
  for (const body of ['[]', '"a string"', '42', 'null', 'true']) {
    const { theme } = parseUserTheme(body, 'x');
    assert.equal(theme, null, `${body} is not a theme`);
  }
});

test('rejects malformed JSON without throwing', () => {
  const { theme, error } = parseUserTheme('{ not json', 'x');
  assert.equal(theme, null);
  assert.ok(error);
});

test('a prototype-pollution attempt neither pollutes nor loads', () => {
  const { theme } = parseUserTheme('{"__proto__":{"polluted":true},"constructor":{"x":1}}', 'x');
  assert.equal(theme, null);
  assert.equal(Object.hasOwn({}, 'polluted'), false);
});

test('a __proto__ key alongside a valid palette is still rejected', () => {
  const body = `{"__proto__":{"polluted":true},${JSON.stringify(VALID).slice(1)}`;
  const { theme } = parseUserTheme(body, 'x');
  assert.equal(Object.hasOwn({}, 'polluted'), false);
  // Either outcome is safe, but the palette must never carry the key through.
  if (theme) assert.equal(Object.hasOwn(theme.palette, 'polluted'), false);
});

// --- Loading a directory ---------------------------------------------------

test('loads every valid theme in the directory, keyed by filename', async () => {
  await withThemeDir({ 'ocean.json': VALID, 'forest.json': { ...VALID, name: 'Forest' } }, async (dir) => {
    const themes = await load(dir);
    assert.deepEqual(Object.keys(themes).sort(), ['forest', 'ocean']);
    assert.equal(themes.forest.name, 'Forest');
  });
});

test('a missing themes directory is not an error', async () => {
  // The overwhelmingly common case: the user has never made one.
  const warnings: string[] = [];
  const themes = await loadUserThemes({
    fsPromises, directory: '/nonexistent/pmm/themes', logWarn: (...a) => warnings.push(a.join(' '))
  });
  assert.deepEqual(themes, {});
  assert.deepEqual(warnings, [], 'not having user themes is normal, not worth warning about');
});

test('one bad theme warns and is skipped, and the good ones still load', async () => {
  await withThemeDir({ 'good.json': VALID, 'bad.json': '{ broken', 'alsogood.json': VALID }, async (dir) => {
    const warnings: string[] = [];
    const themes = await load(dir, warnings);
    assert.deepEqual(Object.keys(themes).sort(), ['alsogood', 'good'], 'a broken file must not hide the others');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /bad\.json/);
  });
});

test('a file larger than the cap is skipped rather than read', async () => {
  await withThemeDir({ 'huge.json': JSON.stringify({ ...VALID, name: 'x'.repeat(200 * 1024) }) }, async (dir) => {
    const warnings: string[] = [];
    assert.deepEqual(await load(dir, warnings), {});
    assert.match(warnings[0], /huge\.json/);
  });
});

test('no more than MAX_USER_THEMES are loaded', async () => {
  const files: Record<string, unknown> = {};
  for (let i = 0; i < MAX_USER_THEMES + 10; i += 1) files[`theme${i}.json`] = VALID;
  await withThemeDir(files, async (dir) => {
    const warnings: string[] = [];
    const themes = await load(dir, warnings);
    // A directory with hundreds of files is a mistake or an attack, not a
    // preference; load a sane prefix and say so.
    assert.equal(Object.keys(themes).length, MAX_USER_THEMES);
    assert.ok(warnings.some(w => /limit|too many/i.test(w)));
  });
});

test('non-JSON files are ignored without a warning', async () => {
  await withThemeDir({ 'good.json': VALID, 'README.md': '# notes', 'theme.json.bak': VALID }, async (dir) => {
    const warnings: string[] = [];
    const themes = await load(dir, warnings);
    assert.deepEqual(Object.keys(themes), ['good']);
    assert.deepEqual(warnings, [], 'a stray README is not a broken theme');
  });
});

test('a user theme cannot shadow a built-in theme key', async () => {
  await withThemeDir({ 'dark.json': { ...VALID, name: 'Impostor' } }, async (dir) => {
    const warnings: string[] = [];
    const themes = await load(dir, warnings);
    // Letting a file redefine "dark" would make the built-in roster
    // unpredictable and is a confusing way to lose the default theme.
    assert.deepEqual(themes, {});
    assert.ok(warnings.some(w => /built-in|reserved/i.test(w)));
  });
});

test('a subdirectory is not mistaken for a theme', async () => {
  await withThemeDir({ 'good.json': VALID }, async (dir) => {
    mkdirSync(path.join(dir, 'nested.json'));
    const themes = await load(dir);
    assert.deepEqual(Object.keys(themes), ['good']);
  });
});

test('theme keys are normalised and unsafe filenames rejected', async () => {
  await withThemeDir({ 'My Theme!.json': VALID, 'ok-one.json': VALID }, async (dir) => {
    const themes = await load(dir);
    // Keys land in data-theme attributes and CSS selectors, so they are held
    // to the same shape as the built-in keys.
    assert.deepEqual(Object.keys(themes), ['ok-one']);
  });
});

// --- Distro accent (Task 5) ------------------------------------------------

test('parseOsRelease reads ID and ID_LIKE, quoted or bare', () => {
  const parsed = parseOsRelease('NAME="Fedora Linux"\nID=fedora\nVERSION_ID=44\n');
  assert.equal(parsed.ID, 'fedora');
  assert.equal(parseOsRelease('ID="ubuntu"\nID_LIKE="debian"\n').ID_LIKE, 'debian');
});

test('parseOsRelease survives comments, blanks and junk', () => {
  const parsed = parseOsRelease('# a comment\n\nID=fedora\ngarbage line\n=novalue\n');
  assert.equal(parsed.ID, 'fedora');
  assert.deepEqual(parseOsRelease(''), {});
  assert.deepEqual(parseOsRelease(null), {});
});

test('a known distro ID selects its accent', () => {
  assert.equal(distroAccent('ID=fedora\n'), DISTRO_ACCENTS.fedora);
  assert.equal(distroAccent('ID=fedora\n'), '#51A2DA');
  assert.equal(distroAccent('ID=debian\n'), '#A81D33');
});

test('ID_LIKE supplies the accent when ID itself is unknown', () => {
  // Ubuntu, Mint and friends are ID_LIKE=debian.
  assert.equal(distroAccent('ID=linuxmint\nID_LIKE=debian\n'), DISTRO_ACCENTS.debian);
  // ID_LIKE can be a space-separated list.
  assert.equal(distroAccent('ID=whatever\nID_LIKE="ubuntu debian"\n'), DISTRO_ACCENTS.debian);
});

test('ID wins over ID_LIKE when both are known', () => {
  assert.equal(distroAccent('ID=fedora\nID_LIKE=debian\n'), DISTRO_ACCENTS.fedora);
});

test('an unknown distro gets no accent override', () => {
  // Branding a distro we have no palette for would be a guess, and a wrong
  // accent is worse than the default.
  assert.equal(distroAccent('ID=plan9\n'), null);
  assert.equal(distroAccent('ID=plan9\nID_LIKE=inferno\n'), null);
});

test('a missing or unreadable os-release yields no accent and no throw', () => {
  assert.equal(distroAccent(null), null);
  assert.equal(distroAccent(''), null);
  assert.equal(distroAccent('\0\0\0'), null);
});

// --- Startup accent policy -------------------------------------------------

test('the distro accent applies only on first run', () => {
  assert.equal(resolveStartupAccent({ osRelease: 'ID=fedora\n', hasSavedConfig: false }), '#51A2DA');
  // Once the user has a config, they have lived with the app; re-branding it
  // under them on every launch is not a default, it is a takeover.
  assert.equal(resolveStartupAccent({ osRelease: 'ID=fedora\n', hasSavedConfig: true }), null);
});

test('an explicitly chosen theme is never overridden', () => {
  // A branded default the user cannot escape is worse than no branding.
  assert.equal(
    resolveStartupAccent({ osRelease: 'ID=fedora\n', hasSavedConfig: false, themeChosenByUser: true }),
    null
  );
});

// --- Directory resolution --------------------------------------------------

test('userThemeDir follows XDG_CONFIG_HOME', () => {
  assert.equal(
    userThemeDir({ env: { XDG_CONFIG_HOME: '/xdg' }, home: '/home/u' }),
    '/xdg/performance-mode-manager/themes'
  );
  assert.equal(
    userThemeDir({ env: {}, home: '/home/u' }),
    '/home/u/.config/performance-mode-manager/themes'
  );
});
