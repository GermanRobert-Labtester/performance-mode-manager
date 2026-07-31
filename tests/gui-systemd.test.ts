import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SystemdView,
  parseSystemdCommand,
  parseSystemOpsSnapshot,
} from '../branches/gui/gui-systemd.js';

test('systemd renderer bounds and validates the snapshot it renders', () => {
  const snapshot = parseSystemOpsSnapshot({
    bootBackend: { backend: '<grub>', distroFamily: 'fedora' },
    kernelParams: [
      { key: 'amd_pstate', category: 'amd', source: '<cmdline>', booted: 'active', pending: 'active' },
      { key: 'bad', category: 'shell', source: 'ignored' },
    ],
    packages: { prediction: { packageCount: 4, warnings: ['<reboot>'] } },
    systemd: {
      security: {
        unsafeCount: 2,
        services: [
          { unit: 'web.service', exposure: 8.5, predicate: 'UNSAFE' },
          { unit: 'api.socket', exposure: 4, predicate: 'MEDIUM' },
          { unit: 'session.scope', exposure: 9, predicate: 'UNSAFE' },
          { unit: '../../evil.service', exposure: 10, predicate: 'UNSAFE' },
        ],
      },
      timers: { timers: [{ unit: 'one.timer' }], optimization: { collisions: [{ slot: '<now>', units: ['a.timer', 'b.timer'] }] } },
      mac: { mac: { mac: 'selinux' }, hardeningNote: '<watch denials>' },
    },
    cron: {
      entries: [
        { id: '/etc/crontab:0:daily', schedule: 'daily', command: '/usr/bin/true' },
        { id: 'bad;$id', schedule: '* * * * *', command: 'evil' },
      ],
    },
    kernelTuning: {
      schedulers: [
        { key: 'sched_latency_ns', current: 3_000_000, default: 6_000_000, note: 'desktop' },
        { key: 'unknown_key', current: 1, default: 1 },
      ],
    },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.bootBackend.backend, '<grub>');
  assert.equal(snapshot.kernelParams.length, 1);
  assert.equal(snapshot.systemd.security.services[0]?.canHarden, true);
  assert.equal(snapshot.systemd.security.services[1]?.canInspect, true);
  assert.equal(snapshot.systemd.security.services[1]?.canHarden, false);
  assert.equal(snapshot.systemd.security.services[2]?.canInspect, false);
  assert.equal(snapshot.systemd.security.services[3]?.canHarden, false);
  assert.deepEqual(snapshot.systemd.timers.collisions[0]?.units, ['a.timer', 'b.timer']);
  assert.equal(snapshot.cron[0]?.canMigrate, true);
  assert.equal(snapshot.cron[1]?.canMigrate, false);
  assert.equal(snapshot.kernelTuning.schedulers.length, 1);
  assert.equal(parseSystemOpsSnapshot(null), null);
});

test('systemd renderer creates only closed, validated commands', () => {
  assert.deepEqual(parseSystemdCommand('harden', { unit: 'web.service' }), {
    action: 'harden', unit: 'web.service', freshAuth: true,
  });
  assert.deepEqual(parseSystemdCommand('inspect-unit', { unit: 'api.socket' }), {
    action: 'inspect-unit', unit: 'api.socket', freshAuth: false,
  });
  assert.deepEqual(parseSystemdCommand('sched-default', {
    schedKey: 'sched_latency_ns', schedDefault: '6000000',
  }), {
    action: 'sched-default', key: 'sched_latency_ns', value: 6_000_000, freshAuth: true,
  });
  assert.deepEqual(parseSystemdCommand('filter-category', { category: 'security' }), {
    action: 'filter-category', category: 'security', freshAuth: false,
  });
  assert.equal(parseSystemdCommand('harden', { unit: 'api.socket' }), null);
  assert.equal(parseSystemdCommand('inspect-unit', { unit: 'session.scope' }), null);
  assert.equal(parseSystemdCommand('migrate-cron', { cronId: 'bad;$id' }), null);
  assert.equal(parseSystemdCommand('sched-default', { schedKey: 'shell', schedDefault: '-1' }), null);
  assert.equal(parseSystemdCommand('shell', {}), null);
});

test('scheduler reset requires successful fresh authentication before mutation', async () => {
  const originalElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  class FakeElement {
    readonly dataset = {
      sysAction: 'sched-default',
      schedKey: 'sched_latency_ns',
      schedDefault: '6000000',
    };
    closest(selector: string): FakeElement | null {
      return selector.includes('data-sys-action') ? this : null;
    }
    setAttribute(): void {}
    removeAttribute(): void {}
  }
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: FakeElement });
  try {
    let authCalls = 0;
    let mutationCalls = 0;
    const view = new SystemdView({
      getSystemOpsSnapshot: async () => ({}),
      applyHardening: async () => ({ success: true }),
      migrateCron: async () => ({ success: true }),
      commitEtcConfig: async () => ({ success: true }),
      applyDracutOptimized: async () => ({ success: true }),
      regenerateInitramfs: async () => ({ success: true }),
      applySchedulerTunable: async () => { mutationCalls += 1; return { success: true }; },
      runKconfigTuneStep: async () => ({}),
      getServiceSecurityDetail: async () => ({}),
      authenticateFresh: async () => { authCalls += 1; return { ok: false }; },
    });
    const event = new Event('click');
    Object.defineProperty(event, 'target', { value: new FakeElement() });
    await view.onClick(event);
    assert.equal(authCalls, 1);
    assert.equal(mutationCalls, 0);
  } finally {
    if (originalElement) Object.defineProperty(globalThis, 'Element', originalElement);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});
