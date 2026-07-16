// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { asSessionExportFormat, SESSION_EXPORT_FORMATS } from '../branches/shared/ipc-validators/qol.js';

test('asSessionExportFormat accepts markdown, json, and html', () => {
  for (const format of SESSION_EXPORT_FORMATS) {
    assert.equal(asSessionExportFormat(format), format);
    assert.equal(asSessionExportFormat(format.toUpperCase()), format);
  }
});

test('asSessionExportFormat rejects unknown formats', () => {
  assert.equal(asSessionExportFormat('yaml'), null);
  assert.equal(asSessionExportFormat(null), null);
  assert.equal(asSessionExportFormat({}), null);
});