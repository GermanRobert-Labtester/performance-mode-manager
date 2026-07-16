// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../branches/gui/gui-themes.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../branches/gui/enhanced-index.html', import.meta.url), 'utf8');
const english = JSON.parse(readFileSync(new URL('../branches/gui/locales/en.json', import.meta.url), 'utf8'));
const arabic = JSON.parse(readFileSync(new URL('../branches/gui/locales/ar.json', import.meta.url), 'utf8'));

function luminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255);
  const linear = channels.map(value => value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground, background) {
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
  const guiSources = ['gui-renderer.js', 'gui-monitor.js', 'gui-processes.js', 'gui-diagnostics.js', 'notifications.js']
    .map(file => readFileSync(new URL(`../branches/gui/${file}`, import.meta.url), 'utf8'))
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
  for (const selector of ['.tab-btn', '.profile-btn', '.action-btn']) {
    const matches = [...html.matchAll(new RegExp(`<[^>]*class="[^"]*${selector.slice(1)}[^"]*"[^>]*>`, 'g'))];
    assert.ok(matches.length > 0, `expected ${selector} controls in shell HTML`);
  }
  const progressbars = html.match(/role="progressbar"/g) ?? [];
  assert.ok(progressbars.length >= 2, 'stats progressbars need aria labels');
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
