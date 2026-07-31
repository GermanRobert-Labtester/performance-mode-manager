import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs/promises';
import os from 'os';
import {
  sanitizePrivilegedContent,
  writePrivilegedFile,
} from '../branches/shared/tuning/privileged-file-write.js';

test('writePrivilegedFile copies via argv and never embeds content in a shell script', async () => {
  const calls: { cmd: string; args: readonly string[]; body?: string }[] = [];
  const auth = {
    async runPrivileged(cmd: string, args: readonly string[]) {
      // Capture payload before helper deletes the temp tree.
      const body = await fs.readFile(String(args[1]), 'utf8');
      calls.push({ cmd, args, body });
      return { success: true, stdout: '', stderr: '' };
    }
  };
  const payload = 'line1\nPMM_EOF\nid; rm -rf /\nline3\n';
  const dest = '/etc/systemd/system/pmm-test.service';
  const result = await writePrivilegedFile(auth, dest, payload);
  assert.equal(result.success, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'cp');
  assert.equal(calls[0].args[0], '--');
  assert.equal(calls[0].args[2], dest);
  assert.equal(calls[0].body, payload);
  assert.ok(calls[0].args[1].startsWith(os.tmpdir()));
  assert.ok(!calls.some(c => c.cmd === 'bash'));
});

test('writePrivilegedFile rejects unsafe destinations', async () => {
  const auth = { async runPrivileged() { return { success: true }; } };
  assert.equal((await writePrivilegedFile(auth, 'relative', 'x')).success, false);
  assert.equal((await writePrivilegedFile(auth, '/tmp/x\ny', 'x')).success, false);
  assert.equal((await writePrivilegedFile(null, '/etc/x', 'x')).success, false);
});

test('writePrivilegedFile mkdirParent uses mkdir -p before cp', async () => {
  const calls: { cmd: string; args: readonly string[] }[] = [];
  const auth = {
    async runPrivileged(cmd: string, args: readonly string[]) {
      calls.push({ cmd, args });
      return { success: true };
    }
  };
  await writePrivilegedFile(auth, '/etc/systemd/system/foo.service.d/pmm.conf', '[Service]\n', {
    mkdirParent: true,
  });
  assert.equal(calls[0].cmd, 'mkdir');
  assert.deepEqual(calls[0].args, ['-p', '--', '/etc/systemd/system/foo.service.d']);
  assert.equal(calls[1].cmd, 'cp');
});

test('writePrivilegedFile strips NULs and normalizes CR/LF before write (SEC-03)', async () => {
  assert.equal(sanitizePrivilegedContent('a\0b\r\nc\rd'), 'ab\nc\nd');

  let body = '';
  const auth = {
    async runPrivileged(cmd: string, args: readonly string[]) {
      if (cmd === 'cp') body = await fs.readFile(String(args[1]), 'utf8');
      return { success: true, stdout: '', stderr: '' };
    },
  };
  const result = await writePrivilegedFile(auth, '/proc/sys/vm/swappiness', '60\r\n\0extra');
  assert.equal(result.success, true);
  assert.equal(body, '60\nextra');
});
