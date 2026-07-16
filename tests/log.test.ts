// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDebugEnabled } from '../branches/shared/log.js';

test('isDebugEnabled follows PMM_DEBUG and NODE_ENV', () => {
  const originalDebug = process.env.PMM_DEBUG;
  const originalEnv = process.env.NODE_ENV;
  try {
    delete process.env.PMM_DEBUG;
    process.env.NODE_ENV = 'production';
    assert.equal(isDebugEnabled(), false);

    process.env.PMM_DEBUG = '1';
    assert.equal(isDebugEnabled(), true);

    delete process.env.PMM_DEBUG;
    process.env.NODE_ENV = 'development';
    assert.equal(isDebugEnabled(), true);
  } finally {
    if (originalDebug === undefined) {
      delete process.env.PMM_DEBUG;
    } else {
      process.env.PMM_DEBUG = originalDebug;
    }
    process.env.NODE_ENV = originalEnv;
  }
});