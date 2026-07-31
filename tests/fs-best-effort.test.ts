import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  isAbsentFsError,
  isDeniedFsError,
  isExpectedProbeError,
  unlinkBestEffort,
  rmBestEffort,
} from '../branches/shared/fs-best-effort.js';
import { readSys } from '../branches/shared/sys-read.js';

test('isAbsentFsError treats ENOENT as expected', () => {
  assert.equal(isAbsentFsError(Object.assign(new Error('x'), { code: 'ENOENT' })), true);
  assert.equal(isAbsentFsError(Object.assign(new Error('x'), { code: 'EIO' })), false);
});

test('isDeniedFsError treats EACCES/EPERM as expected probe denials', () => {
  assert.equal(isDeniedFsError(Object.assign(new Error('x'), { code: 'EACCES' })), true);
  assert.equal(isExpectedProbeError(Object.assign(new Error('x'), { code: 'EPERM' })), true);
});

test('unlinkBestEffort is quiet when file is already gone', async () => {
  const missing = path.join(os.tmpdir(), `pmm-absent-${Date.now()}-${Math.random()}.tmp`);
  const ok = await unlinkBestEffort(missing);
  assert.equal(ok, false);
});

test('unlinkBestEffort removes an existing temp file', async () => {
  const file = path.join(os.tmpdir(), `pmm-exist-${Date.now()}.tmp`);
  await fs.writeFile(file, 'x', { mode: 0o600 });
  assert.equal(await unlinkBestEffort(file), true);
  await assert.rejects(fs.access(file));
});

test('rmBestEffort removes a temp directory tree', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-rm-'));
  await fs.writeFile(path.join(dir, 'a'), '1');
  assert.equal(await rmBestEffort(dir), true);
  await assert.rejects(fs.access(dir));
});

test('readSys returns null for missing optional sysfs without throwing', async () => {
  const value = await readSys('/sys/class/pmm-does-not-exist/value');
  assert.equal(value, null);
});

test('readSys refuses unsafe paths', async () => {
  const value = await readSys('../../etc/passwd');
  assert.equal(value, null);
});
