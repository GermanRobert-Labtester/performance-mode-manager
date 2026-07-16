// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseKdeGlobals } from '../branches/shared/ui/kde-colors.js';

// Real (representative) Breeze Dark / Breeze Light [Colors:View] bodies, as
// KDE writes them to ~/.config/kdeglobals: decimal "r,g,b" triples, not hex.
const BREEZE_DARK = `[Colors:View]
BackgroundNormal=27,29,30
BackgroundAlternate=35,38,39
ForegroundNormal=239,240,241
DecorationFocus=61,174,233
DecorationHover=61,174,233

[General]
ColorScheme=BreezeDark
Name=Breeze Dark
`;

const BREEZE_LIGHT = `[Colors:View]
BackgroundNormal=252,252,252
BackgroundAlternate=239,240,241
ForegroundNormal=35,38,41
DecorationFocus=61,174,233
DecorationHover=61,174,233

[General]
ColorScheme=BreezeLight
Name=Breeze Light
`;

// --- real-world schemes -------------------------------------------------------

test('parses a real Breeze Dark kdeglobals body into dark tokens', () => {
  const result = parseKdeGlobals(BREEZE_DARK);
  assert.ok(result);
  assert.equal(result.dark, true);
  assert.equal(result.tokens['bg-primary'], '#1b1d1e');
  assert.equal(result.tokens['bg-secondary'], '#232627');
  assert.equal(result.tokens.text, '#eff0f1');
  assert.equal(result.tokens.primary, '#3daee9');
});

test('parses a real Breeze Light kdeglobals body into light tokens', () => {
  const result = parseKdeGlobals(BREEZE_LIGHT);
  assert.ok(result);
  assert.equal(result.dark, false);
  assert.equal(result.tokens['bg-primary'], '#fcfcfc');
  assert.equal(result.tokens['bg-secondary'], '#eff0f1');
  assert.equal(result.tokens.text, '#232629');
  assert.equal(result.tokens.primary, '#3daee9');
});

// --- accent handling ----------------------------------------------------------

test('a custom AccentColor under [General] overrides DecorationFocus for the primary token', () => {
  const body = `[General]
AccentColor=218,68,83

${BREEZE_LIGHT}`;
  const result = parseKdeGlobals(body);
  assert.ok(result);
  assert.equal(result.tokens.primary, '#da4453');
});

test('falls back to DecorationFocus for the primary token when there is no AccentColor', () => {
  const result = parseKdeGlobals(BREEZE_DARK);
  assert.equal(result.tokens.primary, '#3daee9');
});

// --- dark/light derived from luminance, not the scheme name -------------------

test('derives dark from BackgroundNormal luminance, ignoring a stale scheme name', () => {
  // A user who hand-edits their palette keeps whatever ColorScheme name KDE
  // wrote originally; the name here says "light" but the background is black.
  const body = `[General]
ColorScheme=BreezeLight
Name=Breeze Light

[Colors:View]
BackgroundNormal=10,10,10
ForegroundNormal=255,255,255
`;
  const result = parseKdeGlobals(body);
  assert.ok(result);
  assert.equal(result.dark, true);
});

// --- structural edge cases -----------------------------------------------------

test('returns null when [Colors:View] is missing entirely', () => {
  const body = `[General]
ColorScheme=BreezeDark
AccentColor=61,174,233
`;
  assert.equal(parseKdeGlobals(body), null);
});

test('tolerates comment lines (# and ;) and blank lines interspersed with real content', () => {
  const body = `; this is a KDE config file
# another comment style

[Colors:View]
; the primary background
BackgroundNormal=27,29,30

BackgroundAlternate=35,38,39
ForegroundNormal=239,240,241
`;
  const result = parseKdeGlobals(body);
  assert.ok(result);
  assert.equal(result.dark, true);
  assert.equal(result.tokens['bg-primary'], '#1b1d1e');
  assert.equal(result.tokens['bg-secondary'], '#232627');
  assert.equal(result.tokens.text, '#eff0f1');
});

test('handles CRLF line endings identically to LF', () => {
  const body = BREEZE_DARK.replace(/\n/g, '\r\n');
  const result = parseKdeGlobals(body);
  assert.ok(result);
  assert.equal(result.dark, true);
  assert.equal(result.tokens['bg-primary'], '#1b1d1e');
  assert.equal(result.tokens.primary, '#3daee9');
});

test('omits a token when its source key is missing, without failing the whole parse', () => {
  const body = `[Colors:View]
BackgroundNormal=27,29,30
`;
  const result = parseKdeGlobals(body);
  assert.ok(result);
  assert.equal(result.tokens['bg-primary'], '#1b1d1e');
  assert.equal(result.tokens.text, undefined);
  assert.equal(result.tokens['bg-secondary'], undefined);
  assert.equal(result.tokens.primary, undefined);
});

test('returns null when BackgroundNormal is present but not a valid rgb triple', () => {
  const body = `[Colors:View]
BackgroundNormal=not,a,color
ForegroundNormal=239,240,241
`;
  assert.equal(parseKdeGlobals(body), null);
});

// --- untrusted / malformed input never throws ----------------------------------

test('returns null for a garbage/binary body instead of throwing', () => {
  const garbage = Buffer.from([0, 1, 2, 255, 254, 128, 64, 10, 0, 200, 199]).toString('binary');
  assert.doesNotThrow(() => parseKdeGlobals(garbage));
  assert.equal(parseKdeGlobals(garbage), null);
});

test('returns null for an empty string', () => {
  assert.equal(parseKdeGlobals(''), null);
});

test('returns null for whitespace-only input', () => {
  assert.equal(parseKdeGlobals('   \n\t  \n'), null);
});

test('returns null for non-string input rather than throwing', () => {
  for (const bad of [null, undefined, 42, {}, [], true]) {
    assert.doesNotThrow(() => parseKdeGlobals(bad));
    assert.equal(parseKdeGlobals(bad), null);
  }
});
