import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../branches/gui/gui-themes.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../branches/gui/enhanced-index.html', import.meta.url), 'utf8');
const english = JSON.parse(readFileSync(new URL('../branches/gui/locales/en.json', import.meta.url), 'utf8'));
const arabic = JSON.parse(readFileSync(new URL('../branches/gui/locales/ar.json', import.meta.url), 'utf8'));

function readGuiSource(stem: string): string {
  for (const extension of ['ts', 'js']) {
    const url = new URL(`../branches/gui/${stem}.${extension}`, import.meta.url);
    if (existsSync(url)) return readFileSync(url, 'utf8');
  }
  throw new Error(`Missing GUI source for ${stem}`);
}

// Every renderer module, so structural a11y guards cover new tabs automatically
// instead of only the handful a test happens to name.
const GUI_DIR = new URL('../branches/gui/', import.meta.url);
const guiModules: ReadonlyArray<readonly [string, string]> = readdirSync(GUI_DIR)
  .filter(name => name.endsWith('.ts'))
  .map(name => [name, readFileSync(new URL(name, GUI_DIR), 'utf8')] as const);

/** Local `./x.js` imports, so a panel that delegates rendering is still covered. */
function withLocalImports(source: string): string[] {
  const imported = [...source.matchAll(/from '\.\/([\w-]+)\.js'/g)]
    .map(match => {
      try {
        return readGuiSource(match[1]);
      } catch {
        return '';
      }
    });
  return [source, ...imported];
}

function luminance(hex: string): number {
  const channels = (hex.match(/[a-f\d]{2}/gi) ?? []).map(value => parseInt(value, 16) / 255);
  const linear = channels.map(value => value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('all GUI themes meet WCAG AA for primary and secondary text', () => {
  const themes = [...css.matchAll(/\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)]
    .filter(([, name]) => name !== 'auto');
  assert.ok(themes.length >= 23, 'expected all theme palettes to be audited');

  for (const [, name, body] of themes) {
    const values = Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(match => [match[1], match[2]])
    );
    assert.ok(
      contrast(values['text-primary'], values['bg-primary']) >= 4.5,
      `${name}: primary text must have at least 4.5:1 contrast`
    );
    assert.ok(
      contrast(values['text-secondary'], values['bg-secondary']) >= 4.5,
      `${name}: secondary text must have at least 4.5:1 contrast`
    );
  }
});

test('TUI theme muted text meets WCAG AA against terminal backgrounds', () => {
  const source = readFileSync(new URL('../branches/tui/themes.ts', import.meta.url), 'utf8');
  const mutedColors = [...source.matchAll(/muted:\s*'(#[0-9a-f]{6})'/gi)].map(match => match[1]);
  assert.ok(mutedColors.length >= 15, 'expected TUI palettes with muted colors');

  // Pair each muted with the nearest preceding dark: true/false flag in source.
  const entries = [...source.matchAll(/(?:'([^']+)'|(\w+)):\s*\{[^}]*?dark:\s*(true|false)[^}]*?muted:\s*'(#[0-9a-f]{6})'/gis)];
  assert.ok(entries.length >= 15, `expected themed muted entries, got ${entries.length}`);
  for (const match of entries) {
    const name = match[1] || match[2];
    const isDark = match[3] === 'true';
    const muted = match[4];
    const bg = isDark ? '#000000' : '#ffffff';
    assert.ok(
      contrast(muted, bg) >= 4.5,
      `${name} muted ${muted} must be ≥4.5:1 on ${bg}`
    );
  }
});

test('translation catalogues cover declarative UI keys with RTL fallback support', () => {
  const declarativeKeys = new Set([
    ...[...html.matchAll(/data-i18n="([^"]+)"/g)].map(match => match[1]),
    ...[...html.matchAll(/data-i18n-attr="([^"]+)"/g)]
      .flatMap(match => match[1].split(',').map(pair => pair.split(':')[1]?.trim()).filter(Boolean))
  ]);
  for (const key of declarativeKeys) assert.ok(english[key], `English catalogue is missing ${key}`);
  const guiSources = ['gui-renderer', 'gui-monitor', 'gui-processes', 'gui-diagnostics', 'notifications']
    .map(readGuiSource)
    .join('\n');
  const runtimeKeys = new Set([...guiSources.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]));
  for (const key of runtimeKeys) assert.ok(english[key], `English catalogue is missing runtime key ${key}`);
  assert.ok(Object.keys(arabic).length > 50, 'Arabic must provide substantial RTL coverage');
});

test('chartAccessibleSummary follows the spec text shape', async () => {
  const { chartAccessibleSummary } = await import('../branches/gui/a11y.js');
  const text = chartAccessibleSummary({
    label: 'CPU temperature',
    value: 67,
    unit: '°C',
    trend: 'stable',
    threshold: 90,
  });
  assert.match(text, /CPU temperature: 67°C, trend: stable, threshold: 90°C/);
});

test('interactive controls in the shell expose accessible names', () => {
  // Buttons carry their name as child text, aria-label, or aria-labelledby.
  // Checking only that the controls exist — as this test used to — cannot fail
  // for an unnamed button, which is the defect it is meant to catch.
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.ok(buttons.length >= 50, `expected the shell to declare buttons, got ${buttons.length}`);
  for (const [, attributes, inner] of buttons) {
    const visibleText = inner.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, ' ').trim();
    const named = visibleText !== ''
      || /\baria-label="[^"]+"/.test(attributes)
      || /\baria-labelledby="[^"]+"/.test(attributes);
    const identity = /\bid="([^"]+)"/.exec(attributes)?.[1] ?? attributes.trim().slice(0, 60);
    assert.ok(named, `<button ${identity}> has no accessible name`);
  }

  // A progressbar with no name or no value announces as an anonymous "0%".
  const progressbars = [...html.matchAll(/<[^>]*\brole="progressbar"[^>]*>/g)].map(([tag]) => tag);
  assert.ok(progressbars.length >= 2, 'stats progressbars need aria labels');
  for (const tag of progressbars) {
    assert.ok(
      /\baria-label(?:ledby)?="[^"]+"/.test(tag),
      `progressbar needs an accessible name: ${tag.slice(0, 80)}`
    );
    assert.ok(
      /\baria-valuenow="/.test(tag),
      `progressbar needs aria-valuenow: ${tag.slice(0, 80)}`
    );
  }
});

test('every tab is wired to a panel and every panel back to its tab', () => {
  // Without aria-controls a screen reader announces "Developer, tab" with no
  // way to reach or identify what it opens, and a panel with no
  // aria-labelledby is announced as an unnamed region. The main tab strip does
  // both; the settings sub-navigation was built without them.
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));

  const tabs = [...html.matchAll(/<[^>]*\brole="tab"[^>]*>/g)].map(([tag]) => tag);
  assert.ok(tabs.length >= 30, `expected the shell to declare tabs, got ${tabs.length}`);
  for (const tag of tabs) {
    const controls = /\baria-controls="([^"]+)"/.exec(tag)?.[1];
    const identity = /\bid="([^"]+)"/.exec(tag)?.[1]
      ?? /\bdata-settings-tab="([^"]+)"/.exec(tag)?.[1]
      ?? tag.slice(0, 60);
    assert.ok(controls, `tab ${identity} has no aria-controls`);
    assert.ok(ids.has(controls), `tab ${identity} points aria-controls at missing #${controls}`);
  }

  const panels = [...html.matchAll(/<[^>]*\brole="tabpanel"[^>]*>/g)].map(([tag]) => tag);
  assert.ok(panels.length >= 30, `expected the shell to declare tabpanels, got ${panels.length}`);
  for (const tag of panels) {
    const labelledBy = /\baria-labelledby="([^"]+)"/.exec(tag)?.[1];
    const identity = /\bid="([^"]+)"/.exec(tag)?.[1] ?? tag.slice(0, 60);
    assert.ok(labelledBy, `tabpanel ${identity} has no aria-labelledby`);
    assert.ok(ids.has(labelledBy), `tabpanel ${identity} points aria-labelledby at missing #${labelledBy}`);
  }
});

test('every panel that starts aria-busy has an owner that clears it', () => {
  // The shell ships aria-busy="true" so assistive tech knows a panel has not
  // loaded yet. A panel that never clears it stays busy forever: screen readers
  // withhold the live-region updates the panel exists to deliver, and the
  // shell's `[aria-busy="true"] { cursor: progress }` rule leaves a loading
  // cursor over the whole tab long after the data arrived.
  const busyIds = [...html.matchAll(/<[^>]+\baria-busy="true"[^>]*>/g)]
    .map(([tag]) => /\bid="([^"]+)"/.exec(tag)?.[1])
    .filter((id): id is string => Boolean(id));
  assert.ok(busyIds.length >= 20, `expected the shell panels to start busy, got ${busyIds.length}`);

  // The clear has to land on the panel root. Several modules also mark an
  // individual action button busy while it runs; matching "mentions aria-busy"
  // anywhere would accept that per-button clear as proof the panel recovered,
  // which is exactly how three stuck panels went unnoticed.
  const clearsRootBusy = (source: string, id: string): boolean => new RegExp(
    String.raw`(?:this\.root\??|(?<![\w.])root\??|getElementById\('${id}'\)\??)`
    + String.raw`\.(?:setAttribute\('aria-busy',\s*'false'\)|removeAttribute\('aria-busy'\))`
  ).test(source);

  for (const id of busyIds) {
    const owners = guiModules.filter(([, source]) => source.includes(`'${id}'`));
    assert.ok(owners.length > 0, `no GUI module binds #${id}`);
    const reachable = owners.flatMap(([, source]) => withLocalImports(source));
    assert.ok(
      reachable.some(source => clearsRootBusy(source, id)),
      `#${id} starts aria-busy="true" and ${owners.map(([name]) => name).join(', ')} never clears it on the panel root`
    );
  }
});

test('every severity class the GUI emits is defined in a stylesheet', () => {
  // Severity is the app's status vocabulary. A class with no rule renders as
  // plain body text, so a state the code considers noteworthy looks identical
  // to one it does not. The lookbehind keeps the `timeline-severity-*`
  // namespace, which has its own rules, out of this comparison.
  const stylesheets = [
    css,
    readFileSync(new URL('../branches/gui/gui-monitor.css', import.meta.url), 'utf8'),
    readFileSync(new URL('../branches/gui/gui-timeline.css', import.meta.url), 'utf8'),
    html,
  ].join('\n');
  const defined = new Set(
    [...stylesheets.matchAll(/(?<![\w-])\.severity-([a-z-]+)/g)].map(match => match[1])
  );
  const emitted = new Set(
    guiModules.flatMap(([, source]) =>
      [...source.matchAll(/(?<![\w-])severity-([a-z][a-z-]*)/g)].map(match => match[1])
    )
  );
  assert.ok(emitted.size >= 3, `expected the GUI to emit severity classes, got ${emitted.size}`);
  for (const name of emitted) {
    assert.ok(
      defined.has(name),
      `GUI emits class "severity-${name}" but no stylesheet defines it`
    );
  }
});

test('Arabic catalogue is at full parity with English (no untranslated fallbacks)', () => {
  const englishKeys = Object.keys(english);
  const missingInArabic = englishKeys.filter(key => !(key in arabic));
  const extraInArabic = Object.keys(arabic).filter(key => !(key in english));
  assert.deepEqual(
    missingInArabic, [],
    `Arabic is missing ${missingInArabic.length} key(s) that exist in English: ${missingInArabic.join(', ')}`
  );
  assert.deepEqual(
    extraInArabic, [],
    `Arabic has ${extraInArabic.length} stale key(s) absent from English: ${extraInArabic.join(', ')}`
  );
});
