// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveSafeSystemPath,
  sanitizeProcessCommand,
  isSafeIntegerInRange
} from '../branches/shared/safe-path.js';
import { safeJsonParse, safeJsonParseObject } from '../branches/shared/safe-json.js';

test('resolveSafeSystemPath allows proc/sys reads and rejects traversal', () => {
  assert.equal(resolveSafeSystemPath('/proc/meminfo'), '/proc/meminfo');
  assert.equal(resolveSafeSystemPath('/sys/class/thermal/thermal_zone0/temp'), '/sys/class/thermal/thermal_zone0/temp');
  assert.equal(resolveSafeSystemPath('/etc/os-release'), '/etc/os-release');
  assert.equal(resolveSafeSystemPath('/etc/kernel/cmdline'), '/etc/kernel/cmdline');
  assert.equal(resolveSafeSystemPath('/etc/passwd'), null);
  assert.equal(resolveSafeSystemPath('/proc/../etc/passwd'), null);
  assert.equal(resolveSafeSystemPath('proc/meminfo'), null);
  assert.equal(resolveSafeSystemPath('/proc/self/root/etc/passwd'), null);
  assert.equal(resolveSafeSystemPath('/proc/1/cwd/secret'), null);
  // attr/ and ns/ are plain diagnostic nodes, not re-roots — allow them.
  assert.equal(resolveSafeSystemPath('/proc/1/attr/current'), '/proc/1/attr/current');
  assert.equal(resolveSafeSystemPath('/proc/1/ns/user'), '/proc/1/ns/user');
  // fd/ and mem remain blocked as escape hatches.
  assert.equal(resolveSafeSystemPath('/proc/1/fd/0'), null);
  assert.equal(resolveSafeSystemPath('/proc/1/mem'), null);
  assert.equal(resolveSafeSystemPath('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'),
    '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor');
});

test('resolveSafeSystemPath write allow-list is narrower than read', () => {
  assert.equal(
    resolveSafeSystemPath('/proc/sys/vm/drop_caches', { forWrite: true }),
    '/proc/sys/vm/drop_caches'
  );
  assert.equal(resolveSafeSystemPath('/proc/meminfo', { forWrite: true }), null);
  assert.equal(
    resolveSafeSystemPath('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor', { forWrite: true }),
    '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'
  );
});

test('sanitizeProcessCommand strips control characters', () => {
  assert.equal(sanitizeProcessCommand('foo\u0000bar\nbaz'), 'foo bar baz');
  assert.equal(sanitizeProcessCommand(''), '?');
});

test('isSafeIntegerInRange rejects NaN Infinity and floats', () => {
  assert.equal(isSafeIntegerInRange(10, 0, 100), true);
  assert.equal(isSafeIntegerInRange(NaN, 0, 100), false);
  assert.equal(isSafeIntegerInRange(Infinity, 0, 100), false);
  assert.equal(isSafeIntegerInRange(1.5, 0, 100), false);
  assert.equal(isSafeIntegerInRange(101, 0, 100), false);
});

test('safeJsonParse returns fallback for corrupt input', () => {
  assert.deepEqual(safeJsonParse('{"a":1}'), { a: 1 });
  assert.equal(safeJsonParse('{nope', 'fallback'), 'fallback');
  assert.deepEqual(safeJsonParseObject('[1,2]', { ok: true }), { ok: true });
  assert.deepEqual(safeJsonParseObject('{"x":2}', {}), { x: 2 });
});
