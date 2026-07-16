// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { asReadaheadKb } from '../branches/shared/ipc-validators/advancedTuning.js';

test('read-ahead validator permits bounded power-of-two KiB values only', () => {
  assert.equal(asReadaheadKb(128), 128);
  assert.equal(asReadaheadKb('2048'), 2048);
  assert.equal(asReadaheadKb(192), null);
  assert.equal(asReadaheadKb('16;rm -rf /'), null);
  assert.equal(asReadaheadKb(8192), null);
});
