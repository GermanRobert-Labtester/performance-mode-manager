import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePrivilegedInvocation } from '../branches/shared/tuning/sensitive-auth.js';
import { AUTH_CACHE_MAX_MS, SensitiveAuthSession } from '../branches/shared/tuning/sensitive-auth.js';
import { PluginService } from '../branches/shared/codex/plugin-service.js';
import { preflightPluginSource } from '../branches/shared/codex/plugin-interface.js';
import { AppOptimizationService } from '../branches/shared/app-optimization/app-optimization-service.js';

test('privileged dnf/flatpak/docker only accept fixed cleanup argv', () => {
  assert.equal(validatePrivilegedInvocation('dnf', ['clean', 'all']).ok, true);
  assert.equal(validatePrivilegedInvocation('dnf', ['install', 'evil']).ok, false);
  assert.equal(validatePrivilegedInvocation('flatpak', ['uninstall', '--unused', '-y']).ok, true);
  assert.equal(validatePrivilegedInvocation('flatpak', ['install', 'flathub', 'x']).ok, false);
  assert.equal(validatePrivilegedInvocation('docker', ['system', 'prune', '-af', '--volumes']).ok, true);
  assert.equal(validatePrivilegedInvocation('docker', ['run', '-it', 'ubuntu']).ok, false);
  assert.equal(validatePrivilegedInvocation('rpm', ['-V', 'systemd']).ok, true);
  assert.equal(validatePrivilegedInvocation('rpm', ['-e', 'systemd']).ok, false);
});

test('auth soft-cache cannot exceed AUTH_CACHE_MAX_MS', () => {
  const session = new SensitiveAuthSession();
  session.setAuthPolicy({ cacheMs: 3_600_000 });
  assert.equal(session.authCacheMs, AUTH_CACHE_MAX_MS);
});

test('plugin URL rejects loopback/private hosts and userinfo', () => {
  const svc = new PluginService();
  assert.equal(svc.assertSafePluginUrl('https://example.com/p.js'), 'https://example.com/p.js');
  assert.equal(svc.assertSafePluginUrl('http://example.com/p.js'), null);
  assert.equal(svc.assertSafePluginUrl('https://user:pass@evil.com/x'), null);
  assert.equal(svc.assertSafePluginUrl('https://127.0.0.1/p.js'), null);
  assert.equal(svc.assertSafePluginUrl('https://10.0.0.1/p.js'), null);
  assert.equal(svc.assertSafePluginUrl('https://192.168.1.1/p.js'), null);
  assert.equal(svc.assertSafePluginUrl('https://169.254.1.1/p.js'), null);
  assert.equal(svc.assertSafePluginUrl('https://localhost/p.js'), null);
});

test('plugin preflight blocks fs write and net modules', () => {
  const fsWrite = preflightPluginSource("import fs from 'node:fs';\nfs.writeFileSync('/tmp/x','y');", 'w.js');
  assert.equal(fsWrite.ok, false);
  const net = preflightPluginSource("import net from 'node:net';", 'n.js');
  assert.equal(net.ok, false);
});

test('applyLiveRule rejects PID 2 (kthreadd)', async () => {
  const svc = new AppOptimizationService({ rulesFile: '/tmp/pmm-no-rules.json' });
  const result = await svc.applyLiveRule('missing', 2);
  assert.equal(result.success, false);
  assert.match(String(result.error), /Invalid pid/i);
});

test('go-bridge style method names reject mutations and path traversal', async () => {
  // Mirror historical go-bridge ALLOWED_METHODS policy (orphaned ipc-server removed).
  const allowed = {
    monitor: new Set(['getSystemStats', 'getExtendedStats', 'getProcesses', 'getServices']),
    tuning: new Set(['getCurrentProfileKey']),
  };
  function isAllowed(method: string): boolean {
    const [svc, name] = method.split('.');
    if (!svc || !name || method.includes('..')) return false;
    return allowed[svc as keyof typeof allowed]?.has(name) === true;
  }
  assert.equal(isAllowed('monitor.getSystemStats'), true);
  assert.equal(isAllowed('tuning.applyProfile'), false);
  assert.equal(isAllowed('tuning.killProcess'), false);
  assert.equal(isAllowed('monitor.getSystemStats/../../x'), false);
});
