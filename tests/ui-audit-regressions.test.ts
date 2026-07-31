// Regression guards from the 2026-07-16 TUI/GUI deep audit. Each test pins a
// bug that shipped silently because nothing exercised the UI wiring paths:
// undefined theme keys, mixins attached after construction, feedback messages
// erased before they could be read, and raw process names that fail profile
// validation.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { buildThemes, THEME_KEYS as TUI_THEME_KEYS } from '../branches/tui/themes.js';
import {
  THEME_KEYS as GUI_THEME_KEYS, THEME_META, KDE_TOKEN_TO_CSS_VAR,
  USER_TOKEN_TO_CSS_VAR, AppearanceManager
} from '../branches/gui/appearance.js';
import { KDE_TOKEN_KEYS } from '../branches/shared/ipc-validators/theme.js';
import { themeGalleryGroups, TERMINAL_THEME_KEYS } from '../branches/tui/screens/themesettings.js';
import { createTerminalInput } from '../branches/tui/monitor-input.js';
import { ACTIONS } from '../branches/shared/ui/action-registry.js';
import { resolveBindings, parseKeySpec, matchBinding } from '../branches/shared/ui/keybindings.js';
import {
  canonicalProcessName,
  normalizeKillableProcessName,
} from '../branches/shared/tuning/process-policy.js';

const read = (file: string): string => {
  const requested = new URL(`../${file}`, import.meta.url);
  if (!file.endsWith('.js')) return readFileSync(requested, 'utf8');
  const typescript = new URL(`../${file.slice(0, -3)}.ts`, import.meta.url);
  return readFileSync(existsSync(typescript) ? typescript : requested, 'utf8');
};

// --- TUI themes ---------------------------------------------------------------

test('every TUI theme defines all semantic keys used by screens, including danger', () => {
  const themes = buildThemes('truecolor');
  const required = [
    'primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info',
    'text', 'muted', 'danger', 'reset', 'bold', 'dim'
  ];
  for (const [key, theme] of Object.entries(themes)) {
    for (const semantic of required) {
      assert.equal(
        typeof Reflect.get(theme, semantic), 'string',
        `theme "${key}" must define ${semantic} (undefined would print literally in the terminal)`
      );
    }
  }
});

test('TUI danger aliases the error color so destructive prompts stay visible', () => {
  const themes = buildThemes('truecolor');
  for (const [key, theme] of Object.entries(themes)) {
    assert.equal(
      Reflect.get(theme, 'danger'),
      Reflect.get(theme, 'error'),
      `theme "${key}" danger should mirror error`,
    );
  }
});

// --- Theme parity across front-ends --------------------------------------------

test('every GUI theme key has a CSS palette block, metadata, and a card host', () => {
  const css = read('branches/gui/gui-themes.css');
  const html = read('branches/gui/enhanced-index.html');
  assert.ok(html.includes('id="theme-cards"'), 'the settings tab must host the theme card grid');
  for (const meta of THEME_META) {
    assert.ok(css.includes(`[data-theme="${meta.key}"]`), `gui-themes.css is missing a block for "${meta.key}"`);
    assert.ok(typeof meta.label === 'string' && meta.label.length > 0, `theme "${meta.key}" needs a label`);
    assert.ok(['dark', 'light', 'terminal'].includes(meta.group), `theme "${meta.key}" has unknown group "${meta.group}"`);
  }
});

// kde-sync is GUI-only by design, and is the sole exemption below. Only the
// Electron main process reads ~/.config/kdeglobals; a TUI has no business
// taking its colours from a desktop config it may not be running under, and
// gets its light/dark cue from the terminal background instead. A second
// entry here should be argued for, not assumed.
const GUI_ONLY_THEMES = new Set(['kde-sync']);

test('GUI and TUI theme rosters stay in lockstep', () => {
  // The TUI adds terminal-only aliases (amber/mono ↔ amber-crt/monochrome);
  // everything else must exist in both front-ends under the same key.
  const aliasMap = new Map([['amber-crt', 'amber'], ['monochrome', 'mono']]);
  for (const key of GUI_THEME_KEYS) {
    if (GUI_ONLY_THEMES.has(key)) continue;
    const tuiKey = aliasMap.get(key) ?? key;
    assert.ok(TUI_THEME_KEYS.includes(tuiKey), `GUI theme "${key}" has no TUI palette "${tuiKey}"`);
  }
});

test('every KDE token maps to a CSS custom property the stylesheet defines', () => {
  // kde-colors.js speaks the TUI's vocabulary ("text"), the stylesheet
  // speaks its own ("--text-primary"). Nothing at runtime complains when a
  // custom property nobody reads is set — the colour just silently never
  // appears — so the bridge is checked here instead.
  const css = read('branches/gui/gui-themes.css');
  const kdeBlock = /\[data-theme="kde-sync"\]\s*\{([^}]+)\}/.exec(css);
  assert.ok(kdeBlock, 'kde-sync needs a fallback palette block for when kdeglobals is unreadable');

  const tokenToCssVar: Readonly<Record<string, string>> = KDE_TOKEN_TO_CSS_VAR;
  for (const token of KDE_TOKEN_KEYS) {
    const cssVar = tokenToCssVar[token];
    assert.ok(cssVar, `KDE token "${token}" has no CSS custom property mapping`);
    assert.ok(
      kdeBlock[1].includes(`${cssVar}:`),
      `${cssVar} (from KDE token "${token}") is not defined in the kde-sync block`
    );
  }
});

test('the kde-sync fallback block is a complete palette, not just the KDE tokens', () => {
  // Only four tokens arrive from KDE. The rest of the palette has to come
  // from the fallback, or a machine with no readable kdeglobals renders a
  // half-styled window.
  const css = read('branches/gui/gui-themes.css');
  const kdeBlock = /\[data-theme="kde-sync"\]\s*\{([^}]+)\}/.exec(css)?.[1];
  const reference = /\[data-theme="dark"\]\s*\{([^}]+)\}/.exec(css)?.[1];
  assert.ok(kdeBlock, 'kde-sync fallback block missing');
  assert.ok(reference, 'dark reference block missing');
  const varsIn = (block: string) => new Set([...block.matchAll(/(--[a-z-]+):/g)].map(m => m[1]));
  const missing = [...varsIn(reference)].filter(v => !varsIn(kdeBlock).has(v));
  assert.deepEqual(missing, [], `kde-sync is missing palette tokens: ${missing.join(', ')}`);
});

test('every GUI-only theme is genuinely absent from the TUI', () => {
  // Guards the exemption itself: if a TUI palette ever appears under one of
  // these keys, the entry above is stale and the parity check should be
  // doing its job again.
  for (const key of GUI_ONLY_THEMES) {
    assert.ok(GUI_THEME_KEYS.includes(key), `stale exemption: GUI has no theme "${key}"`);
    assert.ok(!TUI_THEME_KEYS.includes(key), `"${key}" now exists in the TUI — drop the exemption`);
  }
});

test('the new personalisation themes exist in both front-ends', () => {
  for (const key of [
    'oled', 'solarized-light', 'night-owl', 'sepia',
    'fedora', 'plasma', 'thermal', 'porcelain'
  ]) {
    assert.ok(GUI_THEME_KEYS.includes(key), `GUI missing theme ${key}`);
    assert.ok(TUI_THEME_KEYS.includes(key), `TUI missing theme ${key}`);
  }
});

// --- TUI theme gallery -----------------------------------------------------------

test('the theme gallery groups cover every TUI theme exactly once', () => {
  const groups = themeGalleryGroups();
  const seen = groups.flatMap(group => group.keys);
  assert.deepEqual([...seen].sort(), [...TUI_THEME_KEYS].sort());
  assert.equal(new Set(seen).size, seen.length, 'no theme may appear in two groups');
  for (const key of TERMINAL_THEME_KEYS) {
    const group = groups.find(g => g.keys.includes(key));
    assert.ok(group, `${key} appears in no gallery group`);
    assert.match(group.label, /TERMINAL/, `${key} belongs in the terminal group`);
  }
});

test('the raw input parser emits Enter as a named return key', () => {
  const input = createTerminalInput();
  const { keys } = input.feed('\r');
  assert.deepEqual(keys, [{ name: 'return', str: '' }]);
  const { keys: newlineKeys } = input.feed('\n');
  assert.deepEqual(newlineKeys, [{ name: 'return', str: '' }]);
});

// --- TUI settings + input queue ----------------------------------------------------

test('the TUI settings screen is wired from menu shortcut 9', () => {
  // Originally a grep for `case '9': await this.showSettings(); break;`. The
  // switch is gone — keys now resolve through the action registry — so this
  // asserts the same invariant against the binding path that actually runs,
  // which also catches a registry entry with no handler behind it.
  const { bindings } = resolveBindings(null, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('9'), 'menu', 'tui', bindings, ACTIONS), 'nav.settings');

  const app = read('branches/tui/tui-app.ts');
  assert.match(app, /\['nav\.settings', \(\) => this\.showSettings\(\)\]/,
    'nav.settings must have a handler in actionHandlers()');
  assert.ok(app.includes("import { showSettingsMixin } from './screens/settings.js'"));
  assert.ok(app.includes('showSettingsMixin'), 'settings mixin must be applied to the prototype');
});

test('every registered TUI action has a handler behind it', () => {
  // The whole point of the registry is that the palette and help can only offer
  // what actually runs. An action with no handler is a menu entry that silently
  // does nothing — the exact class of bug the registry replaced.
  const app = read('branches/tui/tui-app.ts');
  const handlers = new Set([...app.matchAll(/\['([a-z][\w.]+)', (?:async )?\(\)/g)].map(m => m[1]));
  for (const action of ACTIONS) {
    if (!action.surfaces.includes('tui')) continue;
    if (action.scope === 'list') continue; // list keys are handled inside their screens
    assert.ok(handlers.has(action.id), `${action.id} is registered but has no handler`);
  }
});

test('queued input lines are consumed by ask() instead of dropped', () => {
  // BLOAT-01: readline/ask lives in controllers/tui-input.ts
  const app = read('branches/tui/controllers/tui-input.ts');
  assert.ok(app.includes('this.inputQueue.push(line)'),
    'lines arriving without a pending ask must queue');
  assert.match(app, /if \(this\.inputQueue\.length > 0\)/,
    'ask() must drain the queue before waiting on new input');
});

test('every GUI navigation action points at a tab that exists', () => {
  // The palette navigates by switching to action.guiTab. A typo there would be
  // a palette entry that opens nothing, which is precisely the failure mode the
  // registry is supposed to make impossible.
  const html = read('branches/gui/enhanced-index.html');
  for (const action of ACTIONS) {
    if (!action.guiTab) continue;
    assert.ok(action.surfaces.includes('gui'), `${action.id} has a guiTab but is not a GUI action`);
    assert.ok(html.includes(`data-tab="${action.guiTab}"`),
      `${action.id} points at tab "${action.guiTab}", which has no button in the GUI`);
    // The initially-visible panel carries "tab-content active", so match a prefix.
    assert.match(html, new RegExp(`<div id="${action.guiTab}" class="tab-content[ "]`),
      `${action.id} points at tab "${action.guiTab}", which has no panel in the GUI`);
  }
});

test('every non-navigation GUI action has a handler in the renderer', () => {
  // BLOAT-01: runAction handler map lives in controllers/gui-navigation.ts
  const source = read('branches/gui/controllers/gui-navigation.ts');
  const handlers = new Set([...source.matchAll(/'([a-z][\w.]+)': \(\) =>/g)].map(m => m[1]));
  for (const action of ACTIONS) {
    if (!action.surfaces.includes('gui') || action.guiTab) continue;
    assert.ok(handlers.has(action.id),
      `${action.id} is offered in the GUI palette but nothing runs it`);
  }
});

test('gui-monitor respects reduced motion for JS-driven animation deferral', () => {
  const source = read('branches/gui/gui-monitor.js');
  assert.match(source, /shouldAnimateMonitor/);
  assert.match(source, /data-effects|reduced/);
});

test('the command palette styles itself from theme tokens, never literal colors', () => {
  // The palette must work across all 32 themes. A hardcoded hex would look
  // correct on the dark theme and wrong on the other 31 — the exact bug the
  // token system exists to prevent.
  const css = read('branches/gui/gui-themes.css');
  const start = css.indexOf('/* ========== COMMAND PALETTE & HELP OVERLAY');
  assert.ok(start > 0, 'command palette CSS block is missing');
  const block = css.slice(start);
  const literals = block.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)/g) ?? [];
  assert.deepEqual(literals, [], `command palette CSS must use var(--token), found: ${literals.join(', ')}`);
});

test('GUI settings tab exists with theme, appearance, behavior, and language sections', () => {
  const html = read('branches/gui/enhanced-index.html');
  assert.ok(html.includes('data-tab="settings"'), 'settings tab button missing');
  assert.match(html, /<div id="settings" class="tab-content"/, 'settings panel missing');
  const panel = html.slice(html.indexOf('<div id="settings" class="tab-content"'));
  for (const marker of ['id="theme-cards"', 'data-density-option', 'data-pref-toggle', 'id="language-select"']) {
    assert.ok(panel.includes(marker), `settings panel is missing ${marker}`);
  }
});

// --- Custom-mode process names --------------------------------------------------

test('raw command lines with metacharacters fail profile validation, canonical names pass', () => {
  // This is the invariant behind canonicalising in the custom-mode pickers: a
  // raw ps name like this one renders as killable but would be rejected by
  // applyProfile, failing the whole custom profile.
  const raw = 'firefox --new-window https://example.com/?a=1&b=2';
  assert.equal(normalizeKillableProcessName(raw), null);
  assert.equal(canonicalProcessName(raw), 'firefox');
  assert.equal(normalizeKillableProcessName(canonicalProcessName(raw)), 'firefox');
});

test('the TUI custom-mode picker stores canonical process names', () => {
  const source = read('branches/tui/screens/custommode.ts');
  assert.match(source, /canonicalProcessName\(proc\.name\)/,
    'custommode.js must canonicalise names before offering them as toggles');
});

// --- Mixin attachment order ------------------------------------------------------

test('TUI mixins are applied to the prototype before the app is constructed', () => {
  const source = read('branches/tui/tui-app.ts');
  const assignAt = source.indexOf('Object.assign(PerformanceModeTUI.prototype');
  const constructAt = source.indexOf('new PerformanceModeTUI()');
  assert.ok(assignAt > -1 && constructAt > -1, 'expected both mixin assignment and construction');
  assert.ok(assignAt < constructAt, 'mixins must attach before the instance exists');
});

test('GUI mixins are applied to the prototype before initializeGui can run', () => {
  const source = read('branches/gui/gui-renderer.js');
  const assignAt = source.indexOf('Object.assign(GUIRenderer.prototype');
  const initAt = source.indexOf('initializeGui()');
  assert.ok(assignAt > -1 && initAt > -1, 'expected both mixin assignment and initialization');
  assert.ok(assignAt < initAt, 'mixins must attach before initializeGui is invoked');
});

// --- TUI resilience ---------------------------------------------------------------

test('the TUI menu loop shields the app from a crashing screen', () => {
  const source = read('branches/tui/tui-app.ts');
  assert.match(
    source,
    /try\s*\{\s*await this\.handleMenuChoice\(choice\);\s*\}\s*catch/,
    'menuLoop must catch screen errors instead of letting them kill the process'
  );
});

test('clearLoading clears the loading line in place instead of the line above', () => {
  // BLOAT-01: chrome/feedback helpers live in controllers/tui-chrome.ts
  const source = read('branches/tui/controllers/tui-chrome.ts');
  assert.ok(source.includes("\\r\\x1b[2K"), 'clearLoading should carriage-return and clear the current line');
  assert.ok(!source.includes('\\x1b[1A\\x1b[2K'), 'cursor-up clearing erases the wrong line');
});

test('menu profile shortcuts require exact digits', () => {
  // Originally a grep for the /^\d+$/ guard that stopped parseInt("1abc") from
  // applying a profile. Dispatch now goes through the registry, so the guard is
  // structural: only a single keystroke is ever resolved, and a key spec is a
  // single character by definition. Both halves are asserted here because
  // either one alone would let "1abc" through.
  const source = read('branches/tui/tui-app.ts');
  assert.match(source, /if \(choice\.length === 1\) \{/,
    'only a single keystroke may be resolved to an action');

  assert.equal(parseKeySpec('1abc'), null, 'a multi-character key spec must not parse');

  const { bindings } = resolveBindings(null, ACTIONS);
  assert.equal(matchBinding(parseKeySpec('1abc'), 'menu', 'tui', bindings, ACTIONS), null);
  assert.equal(matchBinding(parseKeySpec('1'), 'menu', 'tui', bindings, ACTIONS), 'profile.apply.1');
});

test('the system monitor only enables raw mode on a real TTY', () => {
  const source = read('branches/tui/screens/systemmonitor.ts');
  assert.match(source, /if \(process\.stdin\.isTTY\) \{\s*process\.stdin\.setRawMode\(true\);/,
    'setRawMode on piped stdin throws and crashes the whole TUI');
});

test('TUI screens never clear a feedback message before the user can read it', () => {
  const dir = new URL('../branches/tui/screens/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const lines = readFileSync(new URL(file, dir), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/this\.show(Success|Error|Warning)\(/.test(line)) return;
      const window = lines.slice(i + 1, i + 3).join(' ');
      const clearsImmediately = window.includes('continue;')
        && !window.includes('delay') && !line.includes('delay');
      assert.ok(!clearsImmediately,
        `${file}:${i + 1} shows a message then immediately redraws — add a delay or pause`);
    });
  }
});

// --- GUI teardown -----------------------------------------------------------------

// A user theme's name and key come from a hand-edited file in
// ~/.config/performance-mode-manager/themes. userThemeCardsHtml is the only
// place that text reaches innerHTML, so it is also the only place an
// unescaped quote would turn a theme file into a script tag.
function userCardsFor(userThemes: Record<string, { name: string; dark: boolean; tokens: Record<string, string> }>) {
  // Object.create skips the constructor, which reads localStorage and the DOM.
  const manager = Object.create(AppearanceManager.prototype);
  manager.userThemes = userThemes;
  return manager.userThemeCardsHtml();
}

test('user theme cards escape the name and key from the theme file', () => {
  const html = userCardsFor({
    evil: { name: '"><script>alert(1)</script>', dark: true, tokens: { primary: '#ff0000' } }
  });
  assert.ok(!html.includes('<script>'), 'a theme file must not be able to inject a tag');
  assert.ok(html.includes('&lt;script&gt;'), 'the name should still be shown, escaped');
});

test('user theme cards paint their preview from the theme tokens inline', () => {
  const html = userCardsFor({
    ocean: { name: 'Ocean', dark: true, tokens: { primary: '#3aa0d8', 'bg-primary': '#0b1f2a' } }
  });
  assert.ok(html.includes('--primary:#3aa0d8'), 'primary should reach the card inline');
  assert.ok(html.includes('--bg-primary:#0b1f2a'), 'bg-primary should reach the card inline');
  assert.ok(html.includes('data-theme-option="ocean"'), 'the card must be selectable by key');
  // A user theme has no [data-theme="ocean"] CSS block to fall back on, so the
  // card borrows the built-in block matching its dark flag.
  assert.ok(html.includes('data-theme="dark"'), 'a dark user theme should back onto the dark block');
});

test('a light user theme card backs onto the light block, not the dark one', () => {
  const html = userCardsFor({
    dawn: { name: 'Dawn', dark: false, tokens: { primary: '#3aa0d8' } }
  });
  assert.ok(html.includes('data-theme="light"'), 'a light user theme should back onto the light block');
});

test('user theme cards drop tokens that map to no CSS custom property', () => {
  // `secondary` and `info` are in the TUI vocabulary but drive nothing in the
  // GUI stylesheet. Writing `--secondary` would set a property nothing reads.
  const html = userCardsFor({
    ocean: { name: 'Ocean', dark: true, tokens: { secondary: '#1f6f96', info: '#5bc0eb', primary: '#3aa0d8' } }
  });
  assert.ok(!html.includes('--secondary'), 'secondary maps to no CSS variable');
  assert.ok(!html.includes('--info'), 'info maps to no CSS variable');
  assert.ok(html.includes('--primary:#3aa0d8'), 'the mapped token still lands');
  for (const token of Object.keys({ secondary: 1, info: 1 })) {
    assert.ok(!(token in USER_TOKEN_TO_CSS_VAR), `${token} should have no GUI mapping`);
  }
});

test('no user themes renders no group heading at all', () => {
  assert.equal(userCardsFor({}), '', 'an empty roster must not leave a stray "Your themes" heading');
});

test('every GUI view constructed by the renderer is also destroyed', () => {
  const source = read('branches/gui/gui-renderer.js');
  const constructed = [...source.matchAll(/this\.(\w+) = new \w+View\(/g)].map(m => m[1]);
  assert.ok(constructed.length >= 14, `expected the full view roster, got ${constructed.length}`);
  for (const name of constructed) {
    assert.match(source, new RegExp(`this\\.${name}\\??\\.destroy\\??\\.\\(\\)|this\\.${name}\\.destroy\\?\\.\\(\\)`),
      `destroy() must tear down this.${name} or its listeners leak across reloads`);
  }
});
