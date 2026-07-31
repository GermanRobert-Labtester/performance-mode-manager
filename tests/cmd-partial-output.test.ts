import assert from 'node:assert/strict';
import test from 'node:test';
import { cmd, cmdAllowingPartial } from '../branches/shared/linux-deep/helpers.js';

test('cmd discards output when the command exits non-zero', async () => {
  // Documents the existing contract, which is right for most callers: a
  // non-zero exit usually means the output cannot be trusted.
  const out = await cmd('sh', ['-c', 'printf realdata; exit 1']);
  assert.equal(out, null);
});

test('cmdAllowingPartial keeps stdout when the command exits non-zero', async () => {
  // `find` exits 1 if any directory was unreadable, which on a normal system it
  // always is — /usr holds root-only subtrees. Discarding stdout on that exit
  // code threw away a complete, valid result and reported zero setuid binaries
  // on a machine that has dozens.
  const out = await cmdAllowingPartial('sh', ['-c', 'printf realdata; exit 1']);
  assert.equal(out, 'realdata');
});

test('cmdAllowingPartial still reports null when a failure produced no output', async () => {
  assert.equal(await cmdAllowingPartial('sh', ['-c', 'exit 3']), null);
  assert.equal(await cmdAllowingPartial('pmm-no-such-binary-exists', []), null);
});

test('cmdAllowingPartial returns stdout unchanged on success', async () => {
  assert.equal(await cmdAllowingPartial('printf', ['clean']), 'clean');
});
