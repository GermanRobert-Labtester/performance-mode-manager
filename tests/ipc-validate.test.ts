// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  asServiceName,
  asPid,
  asProfileKey,
  asFindingId,
  asCustomProfile,
  asSchedulerTunableValue,
  asDependencyId,
  ipcError
} from '../branches/shared/ipc-validate.js';

test('asServiceName accepts only allow-listed services', () => {
  assert.equal(asServiceName(''), null);
  assert.equal(asServiceName('../etc'), null);
  assert.equal(asServiceName('not-a-real-service'), null);
  // bluetooth is typically in SAFE_SERVICES; if missing, still null is fine.
  const maybe = asServiceName('bluetooth');
  assert.ok(maybe === null || maybe === 'bluetooth');
});

test('asPid rejects invalid process ids', () => {
  assert.equal(asPid(0), null);
  assert.equal(asPid(1), null);
  assert.equal(asPid(-3), null);
  assert.equal(asPid('nope'), null);
  assert.equal(asPid(42), 42);
  assert.equal(asPid('99'), 99);
});

test('asProfileKey and asFindingId enforce shape', () => {
  assert.equal(asProfileKey('balanced'), 'balanced');
  assert.equal(asProfileKey('bad key'), null);
  assert.equal(asFindingId('thermal-critical'), 'thermal-critical');
  assert.equal(asFindingId('<script>'), null);
});

test('asCustomProfile rejects prototype pollution', () => {
  assert.equal(asCustomProfile(null), null);
  assert.equal(asCustomProfile([]), null);
  assert.equal(asCustomProfile(JSON.parse('{"__proto__":{"x":1}}')), null);
  assert.ok(asCustomProfile({ settings: { turbo: true } }));
});

test('ipcError sanitizes messages', () => {
  const result = ipcError(new Error('fail at /home/alice/secret'));
  assert.equal(result.success, false);
  assert.match(result.error, /home\/<user>/);
});

test('asSchedulerTunableValue rejects negatives and non-finite values', () => {
  assert.equal(asSchedulerTunableValue(-1), null);
  assert.equal(asSchedulerTunableValue(Number.NaN), null);
  assert.equal(asSchedulerTunableValue('nope'), null);
  assert.equal(asSchedulerTunableValue(0), 0);
  assert.equal(asSchedulerTunableValue('24000000'), 24000000);
});

test('asDependencyId allowlists known packages only', () => {
  assert.equal(asDependencyId('ksshaskpass'), 'ksshaskpass');
  assert.equal(asDependencyId('evil'), null);
  assert.equal(asDependencyId(''), null);
});
