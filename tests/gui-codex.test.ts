import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseCodexCommand,
  parseCodexSnapshot,
} from '../branches/gui/gui-codex.js';

const HASH = 'a'.repeat(64);

test('Codex renderer admits only integrity-checked plugin and known script actions', () => {
  const snapshot = parseCodexSnapshot({
    selfImprovement: { ansiblePlaybookYaml: '- hosts: all', shellScript: '#!/bin/sh\ntrue\n' },
    plugins: {
      installed: [{ id: 'already-installed' }],
      catalog: [
        { id: 'safe-plugin', name: '<Safe>', version: '1.0.0', url: 'https://example.com/plugin.js', sha256: HASH },
        { id: 'missing-hash', url: 'https://example.com/nohash.js' },
        { id: '../bad', url: 'https://example.com/bad.js', sha256: HASH },
      ],
    },
    bpftraceLibrary: [
      { id: 'syscall-latency', title: '<Syscalls>', description: '<trace>' },
      { id: '../../../etc/passwd', title: 'bad' },
    ],
  });
  assert.ok(snapshot);
  assert.equal(snapshot.plugins.catalog.length, 1);
  assert.equal(snapshot.plugins.catalog[0]?.id, 'safe-plugin');
  assert.equal(snapshot.bpftrace.length, 1);
  assert.equal(snapshot.bpftrace[0]?.title, '<Syscalls>');

  assert.deepEqual(parseCodexCommand('install-plugin', {
    pluginId: 'safe-plugin', pluginUrl: 'https://example.com/plugin.js', pluginSha: HASH,
  }, snapshot), {
    action: 'install-plugin',
    payload: { id: 'safe-plugin', url: 'https://example.com/plugin.js', sha256: HASH, capabilities: ['read-only'] },
    freshAuth: true,
  });
  assert.deepEqual(parseCodexCommand('bpftrace', { scriptId: 'syscall-latency' }, snapshot), {
    action: 'bpftrace', id: 'syscall-latency',
  });
  assert.equal(parseCodexCommand('install-plugin', {
    pluginId: 'missing-hash', pluginUrl: 'https://example.com/nohash.js', pluginSha: '',
  }, snapshot), null);
  assert.equal(parseCodexCommand('bpftrace', { scriptId: '../../../etc/passwd' }, snapshot), null);
});

test('Codex export commands exist only when validated export text exists', () => {
  const withExports = parseCodexSnapshot({
    selfImprovement: { ansiblePlaybookYaml: '---\n', shellScript: '#!/bin/sh\n' },
  });
  const withoutExports = parseCodexSnapshot({ selfImprovement: {} });
  assert.ok(withExports);
  assert.ok(withoutExports);
  assert.deepEqual(parseCodexCommand('export-ansible', {}, withExports), { action: 'export-ansible' });
  assert.deepEqual(parseCodexCommand('export-shell', {}, withExports), { action: 'export-shell' });
  assert.equal(parseCodexCommand('export-ansible', {}, withoutExports), null);
  assert.equal(parseCodexCommand('shell', {}, withExports), null);
});

test('Codex snapshot boundary rejects cycles and accessors without invoking them', () => {
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.equal(parseCodexSnapshot(cyclic), null);

  let getterCalls = 0;
  const accessor = Object.defineProperty({}, 'plugins', {
    enumerable: true,
    get() { getterCalls += 1; return {}; },
  });
  assert.equal(parseCodexSnapshot(accessor), null);
  assert.equal(getterCalls, 0);
});

test('plugin removal is a validated fresh-auth action', () => {
  assert.deepEqual(parseCodexCommand('remove-plugin', { pluginId: 'safe-plugin' }, null), {
    action: 'remove-plugin', id: 'safe-plugin', freshAuth: true,
  });
  assert.equal(parseCodexCommand('remove-plugin', { pluginId: '../unsafe' }, null), null);
});
