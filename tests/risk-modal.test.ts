// Task 10: one risk vocabulary, shown the same way in both frontends.
//
// The point of this task is that the two confirmations cannot drift. Today the
// GUI dialog and the TUI prompt are written out separately from the same data,
// which works right up until someone edits one of them. So the risk level and
// its label live in one module, and the tests below are mostly about the things
// that would let them come apart again — or let the meaning depend on colour.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  RISK_LEVELS, riskLevelFor, formatRiskLabel, riskCssVar, riskTuiToken
} from '../branches/shared/ui/risk-levels.js';
import { PROFILES_REQUIRING_CONFIRMATION } from '../branches/shared/tuning/core-profiles.js';
import { SEMANTIC_KEYS } from '../branches/tui/themes.js';

test('every profile needing confirmation maps to exactly one risk level', () => {
  // A profile the modal cannot label is a modal with a blank where the risk
  // should be — the one thing this task exists to prevent.
  for (const profileKey of Object.keys(PROFILES_REQUIRING_CONFIRMATION)) {
    const level = riskLevelFor(profileKey);
    assert.ok(level, `${profileKey} has no risk level`);
    assert.ok(RISK_LEVELS[level], `${profileKey} maps to unknown level ${level}`);
  }
});

test('an unknown profile is treated as high risk, not as no risk', () => {
  // Fail closed. A profile added to PROFILES_REQUIRING_CONFIRMATION without a
  // level is by definition one someone thought was worth confirming.
  assert.equal(riskLevelFor('some-future-profile'), 'high');
  assert.equal(riskLevelFor(undefined), 'high');
});

test('the risk label is text, so it survives without colour', () => {
  // The whole reason this is not just a coloured border: the app ships
  // monochrome, no-color and colour-blind-safe themes, and about 1 in 12 men
  // cannot tell the warning token from the danger one anyway.
  assert.equal(formatRiskLabel('low'), '[LOW RISK]');
  assert.equal(formatRiskLabel('medium'), '[MEDIUM RISK]');
  assert.equal(formatRiskLabel('high'), '[HIGH RISK]');
});

test('each level drives a semantic token in both vocabularies', () => {
  // The two frontends have different token vocabularies — CSS custom properties
  // in the GUI, SEMANTIC_KEYS in the TUI — and this is where they are tied
  // together. A typo here is a colour that silently does not apply.
  assert.equal(riskCssVar('low'), 'var(--success)');
  assert.equal(riskCssVar('medium'), 'var(--warning)');
  assert.equal(riskCssVar('high'), 'var(--danger)');

  for (const level of Object.keys(RISK_LEVELS)) {
    assert.ok(SEMANTIC_KEYS.includes(riskTuiToken(level)),
      `${level} maps to TUI token "${riskTuiToken(level)}", which is not a semantic key`);
  }
});

test('the GUI tokens named here exist in the stylesheet', () => {
  // riskCssVar can name any property it likes; var(--dangerr) would just
  // silently resolve to nothing. This checks the names are real.
  const css = readFileSync(new URL('../branches/gui/gui-themes.css', import.meta.url), 'utf8');
  for (const level of Object.keys(RISK_LEVELS)) {
    const property = riskCssVar(level).replace(/^var\(|\)$/g, '');
    assert.ok(css.includes(`${property}:`), `${property} is not defined in gui-themes.css`);
  }
});

test('extreme-performance is high risk, which is why it is confirmed at all', () => {
  assert.equal(riskLevelFor('extreme-performance'), 'high');
});

test('both frontends render the risk from this module rather than their own words', () => {
  // The regression guard. The two confirmations are written out separately, and
  // the only thing stopping them drifting is that both read the label from here.
  // BLOAT-01: GUI confirm lives in controllers/gui-modals.ts; TUI still in tui-app.ts.
  const gui = readFileSync(new URL('../branches/gui/controllers/gui-modals.ts', import.meta.url), 'utf8');
  const tui = readFileSync(new URL('../branches/tui/tui-app.ts', import.meta.url), 'utf8');

  for (const [surface, source] of [['GUI', gui], ['TUI', tui]]) {
    assert.match(source, /formatRiskLabel/,
      `the ${surface} confirmation must take its risk label from risk-levels.js`);
  }
});

test('the levels are ordered, so "worse than" is answerable', () => {
  // Without this, a caller wanting "is this at least medium?" would compare
  // strings, and 'high' < 'low' alphabetically — the exact wrong answer.
  assert.ok(RISK_LEVELS.high.rank > RISK_LEVELS.medium.rank);
  assert.ok(RISK_LEVELS.medium.rank > RISK_LEVELS.low.rank);
});
