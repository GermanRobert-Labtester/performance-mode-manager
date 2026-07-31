import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileAsync, commandAvailable, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_BUFFER } from '../branches/shared/exec.js';

test('execFileAsync returns stdout for a normal command', async () => {
  const { stdout } = await execFileAsync('printf', ['hello']);
  assert.equal(stdout, 'hello');
});

test('execFileAsync enforces a default timeout that callers can override', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 8000);
  await assert.rejects(
    execFileAsync('sleep', ['5'], { timeout: 50 }),
    (error: unknown) => {
      if (!(error instanceof Error)) return false;
      const killed = Reflect.get(error, 'killed');
      const signal = Reflect.get(error, 'signal');
      return killed === true
        || signal === 'SIGTERM'
        || /tim_?e?d? ?out|ETIMEDOUT/i.test(String(error));
    },
  );
});

test('execFileAsync rejects when output exceeds a small maxBuffer', async () => {
  assert.ok(DEFAULT_MAX_BUFFER >= 8 * 1024 * 1024);
  await assert.rejects(
    execFileAsync('printf', ['%0.sX', ...Array(2000).fill(0)], { maxBuffer: 16 }),
    (error: unknown) => error instanceof Error && /maxBuffer/i.test(error.message),
  );
});

test('execFileAsync never shell-interprets arguments, even if a caller asks for a shell', async () => {
  // Every command in this app is built as an argv array precisely so arguments
  // can never be re-parsed as shell syntax. A caller passing `shell: true` would
  // silently turn that guarantee off for arguments that often carry device
  // names, mount points, and process command lines, so the option is refused
  // at the type level and neutralised here at runtime.
  const { stdout } = await execFileAsync(
    'printf',
    ['%s', '$HOME `id` $(id)'],
    { shell: true } as Parameters<typeof execFileAsync>[2],
  );
  assert.equal(stdout, '$HOME `id` $(id)');
});

test('commandAvailable reports real PATH presence and absence', async () => {
  assert.equal(await commandAvailable('sh'), true);
  assert.equal(await commandAvailable('pmm-definitely-not-a-real-binary'), false);
});

test('commandAvailable probes the binary named in its first argument via PATH walk', async () => {
  // L-10: primary probe is a direct PATH/X_OK walk (no which binary required).
  // Real `sh` is on PATH in every supported environment.
  assert.equal(await commandAvailable('sh'), true);
  // Absolute path that exists and is executable.
  assert.equal(await commandAvailable('/bin/sh'), true);
  // Absolute path that does not exist.
  assert.equal(await commandAvailable('/tmp/pmm-not-a-real-binary-xyz'), false);
});

test('commandAvailable falls back to injected exec when PATH miss', async () => {
  // When the PATH walk fails, the injected exec seam is used (command -v / which).
  const probed: string[][] = [];
  const fakeExec = async (command: string, args: readonly string[] = []) => {
    probed.push([command, ...args]);
    return { stdout: '/usr/bin/fake-tool', stderr: '' };
  };
  // Use a name that will not be on PATH so the fallback path is exercised.
  assert.equal(await commandAvailable('pmm-fake-tool-for-test-only', fakeExec), true);
  assert.ok(probed.length >= 1);
  assert.equal(probed[0][0], 'sh');
});

test('commandAvailable treats a throwing exec as "not installed", not a crash', async () => {
  const failing = async () => { throw new Error('which: no such tool'); };
  assert.equal(await commandAvailable('pmm-definitely-not-a-real-binary-xyz', failing), false);
});

test('execFileAsync preserves text output on rejected commands', async () => {
  await assert.rejects(
    execFileAsync('sh', ['-c', 'printf partial; printf diagnostic >&2; exit 2']),
    (error: unknown) => error instanceof Error
      && Reflect.get(error, 'stdout') === 'partial'
      && Reflect.get(error, 'stderr') === 'diagnostic',
  );
});
