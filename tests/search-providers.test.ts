// Task 7: the providers that feed the global search index.
//
// search-index.js is deliberately I/O-free — every source is injected. This
// module is where that injection actually happens, so it is the only place
// that knows a process has a `pid` and a fwupd device has a `DeviceId`.
//
// The tests below are about the *translation*: a row that reaches the index
// must have a title worth reading and enough `data` for the caller to act on
// it. The services themselves are faked; whether journalctl works is not this
// module's problem, and the index already covers what happens when it doesn't.

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSystemProviders } from '../branches/shared/ui/search-providers.js';
import { SEARCH_CATEGORIES } from '../branches/shared/ui/search-index.js';
import { allActions, actionById } from '../branches/shared/ui/action-registry.js';

// Minimal stand-ins with just the methods the providers call.
function fakeLinuxWideSnapshot() {
  return {
    subsystems: {
      memory: {
        oomDashboard: { topKillCandidates: [{ pid: 99, comm: 'firefox', oomScore: '900', band: 'critical', bandLabel: 'critical' }] },
        oomTimeline: { total: 2, victims: [{ comm: 'firefox', pid: 99 }] },
        swappiness: { current: 60, recommended: 180, shouldChange: true, reason: 'zram workload' },
      },
      gpu: { overview: { count: 1 } },
      timeSync: { report: { level: 'ok', offsetMs: 0.5 } },
    },
    surface: {
      mac: { framework: { primary: 'selinux', label: 'SELinux' } },
      selinux: {
        available: true,
        enforcing: 'Enforcing',
        timeline: { total: 3, topOffenders: [{ comm: 'cursor', count: 5 }] },
        fixes: [{ id: 'f1', title: 'Relabel cursor', type: 'restorecon', confidence: 0.9 }],
      },
      apparmor: { available: false },
    },
  };
}

function fakeLinuxDeepSnapshot() {
  return {
    features: {
      2: { status: 'warning', narrative: 'RT throttle observed in kernel log' },
      29: { status: 'error', narrative: 'SSH password authentication enabled' },
    },
  };
}

function fakeLinuxV3Snapshot() {
  return {
    features: {
      25: { status: 'warning', narrative: 'Container image CVEs detected by trivy' },
      44: { status: 'error', narrative: 'DNS leak test failed — plaintext resolver in use' },
    },
  };
}

function fakeLinuxV4Snapshot() {
  return {
    features: {
      1: { status: 'warning', narrative: 'Landlock ABI missing layers for TCP restrictions' },
      48: { status: 'error', narrative: 'World-readable TLS private key under /etc/ssl' },
    },
  };
}

function fakeLinuxV5Snapshot() {
  return {
    features: {
      4: { status: 'warning', narrative: 'Thin-pool metadata headroom low' },
      131: { status: 'error', narrative: 'RDP port exposed on all interfaces' },
    },
  };
}

function fakeLinuxV6Snapshot() {
  return {
    features: {
      4: { status: 'warning', narrative: 'Flapping USB detector found reconnects' },
      18: { status: 'error', narrative: 'External PCIe risk with TB security none' },
    },
  };
}

function fakeLinuxV7Snapshot() {
  return {
    features: {
      1: { status: 'warning', narrative: 'strace missing from PATH' },
      11: { status: 'error', narrative: 'perf counters unavailable' },
    },
  };
}

function fakeServices(overrides = {}) {
  return {
    monitor: { getProcesses: async () => [] },
    systemdAdmin: { getSecurityAudit: async () => ({ available: true, services: [] }) },
    systemHealth: { getKernelRingBuffer: async () => ({ messages: [] }) },
    firmware: { getFwupdDevices: async () => ({ available: true, devices: [] }) },
    linuxWide: { getSnapshot: async () => fakeLinuxWideSnapshot() },
    linuxDeep: { getSnapshot: async () => fakeLinuxDeepSnapshot() },
    linuxV3: { getSnapshot: async () => fakeLinuxV3Snapshot() },
    linuxV4: { getSnapshot: async () => fakeLinuxV4Snapshot() },
    linuxV5: { getSnapshot: async () => fakeLinuxV5Snapshot() },
    linuxV6: { getSnapshot: async () => fakeLinuxV6Snapshot() },
    linuxV7: { getSnapshot: async () => fakeLinuxV7Snapshot() },
    ...overrides
  };
}

function providerFor(category: string, services: Parameters<typeof createSystemProviders>[0]) {
  const provider = createSystemProviders(services).find(p => p.category === category);
  assert.ok(provider, `no provider registered for category ${category}`);
  return provider;
}

test('every provider claims a category the index accepts', () => {
  // A typo'd category throws at index construction; catching it here names the
  // provider instead of just the bad string.
  for (const provider of createSystemProviders(fakeServices())) {
    assert.ok(SEARCH_CATEGORIES.includes(provider.category),
      `provider claims unknown category ${provider.category}`);
    assert.equal(typeof provider.load, 'function');
  }
});

test('actions come from the registry, not a second hand-kept list', async () => {
  // If this ever drifts, the palette and the search would disagree about what
  // the app can do.
  const rows = await providerFor('Actions', fakeServices()).load();
  assert.equal(rows.length, allActions().length);
  const reload = rows.find(row => row.data?.actionId);
  assert.ok(reload, 'each action row must carry its id, or it cannot be run');
});

test('kernel parameters are searchable by name, which is how people know them', async () => {
  const rows = await providerFor('Kernel', fakeServices()).load();
  const i2c = rows.find(row => row.title.includes('i2c_designware.disable_runtime_pm'));

  assert.ok(i2c?.data, 'the i2c param is the spec acceptance case; it must be present');
  assert.equal(i2c.data.paramKey, 'i2c_designware.disable_runtime_pm');
  assert.ok(i2c.subtitle, 'a bare param key tells a user nothing');
});

test('processes carry their pid, so a hit can be acted on rather than just read', async () => {
  const services = fakeServices({
    monitor: { getProcesses: async () => [{ pid: 4242, name: 'i2c_hid_worker', cpu: 3.5, killable: true }] }
  });
  const rows = await providerFor('Processes', services).load();

  const procRow = rows[0];
  assert.ok(procRow?.data);
  assert.equal(procRow.title, 'i2c_hid_worker');
  assert.equal(procRow.data.pid, 4242);
  assert.match(procRow.subtitle ?? '', /4242/, 'the pid should be visible, not only in data');
});

test('journal lines become rows titled by the message itself', async () => {
  const services = fakeServices({
    systemHealth: {
      getKernelRingBuffer: async () => ({
        messages: [{ line: 'i2c_designware AMDI0010:00: controller timed out', priority: 'warning', match: null }]
      })
    }
  });
  const rows = await providerFor('Journal', services).load();

  const journalRow = rows[0];
  assert.ok(journalRow?.data);
  assert.match(journalRow.title, /controller timed out/);
  assert.equal(journalRow.data.priority, 'warning');
});

test('an unavailable source yields no rows rather than a row saying "unavailable"', async () => {
  // A "fwupd not installed" row would match "i2c" on no evidence and push a
  // real answer down. Absent is better than noisy.
  const services = fakeServices({
    firmware: { getFwupdDevices: async () => ({ available: false, devices: [], note: 'fwupdmgr not installed' }) }
  });
  const rows = await providerFor('Firmware', services).load();
  assert.deepEqual(rows, []);
});

test('a service that returns a malformed payload yields no rows rather than throwing', async () => {
  // These services already swallow their own errors and return shapes like
  // `{ services: [], error }`. The providers must survive the degenerate case.
  const services = fakeServices({
    systemdAdmin: { getSecurityAudit: async () => ({}) },
    systemHealth: { getKernelRingBuffer: async () => null },
    monitor: { getProcesses: async () => null },
    firmware: { getFwupdDevices: async () => undefined }
  });

  for (const provider of createSystemProviders(services)) {
    const rows = await provider.load();
    assert.ok(Array.isArray(rows), `${provider.category} must always return a list`);
  }
});

test('services are titled by unit name and carry their exposure score', async () => {
  const services = fakeServices({
    systemdAdmin: {
      getSecurityAudit: async () => ({
        available: true,
        services: [{ unit: 'bluetooth.service', exposure: 8.2, predicate: 'UNSAFE', detail: null }]
      })
    }
  });
  const rows = await providerFor('Services', services).load();

  const serviceRow = rows[0];
  assert.ok(serviceRow?.data);
  assert.equal(serviceRow.title, 'bluetooth.service');
  assert.equal(serviceRow.data.unit, 'bluetooth.service');
  assert.match(serviceRow.subtitle ?? '', /8\.2|UNSAFE/);
});

test('every non-action row names the screen that owns it', async () => {
  // This is the whole complaint the feature answers: "i2c" hits a kernel
  // message, a parameter and a process, and today you must already know which
  // of five screens holds each one. A row that cannot say where it lives is a
  // dead end, so the search would only half-work.
  const services = fakeServices({
    monitor: { getProcesses: async () => [{ pid: 1, name: 'p', cpu: 0 }] },
    systemdAdmin: { getSecurityAudit: async () => ({ available: true, services: [{ unit: 'u.service', exposure: 1, predicate: 'OK' }] }) },
    systemHealth: { getKernelRingBuffer: async () => ({ messages: [{ line: 'msg', priority: 'info', match: null }] }) },
    firmware: { getFwupdDevices: async () => ({ available: true, devices: [{ id: 'd', name: 'dev' }] }) },
    linuxWide: { getSnapshot: async () => fakeLinuxWideSnapshot() },
    linuxDeep: { getSnapshot: async () => fakeLinuxDeepSnapshot() },
  });

  for (const provider of createSystemProviders(services)) {
    if (provider.category === 'Actions') continue;
    const rows = await provider.load();
    assert.ok(rows.length > 0, `${provider.category} produced nothing to check`);
    for (const row of rows) {
      assert.ok(row.data, `${provider.category} row is missing its data payload`);
      assert.ok(actionById(row.data.navActionId),
        `${provider.category} row points at ${row.data.navActionId}, which is not a registered action`);
    }
  }
});

test('memory rows carry pid and point at the Memory tab', async () => {
  const rows = await providerFor('Memory', fakeServices()).load();
  const oom = rows.find(row => row.id === 'oom:99');
  assert.ok(oom?.data, 'OOM candidate row expected');
  assert.equal(oom.data.navActionId, 'nav.memory');
  assert.equal(oom.data.pid, 99);
  const swap = rows.find(row => row.id === 'swappiness');
  assert.ok(swap?.data, 'swappiness recommendation row expected');
  assert.equal(swap.data.navActionId, 'nav.memory');
});

test('security rows point at the Security tab', async () => {
  const rows = await providerFor('Security', fakeServices()).load();
  assert.ok(rows.some(row => row.id === 'mac-framework'));
  assert.ok(rows.some(row => row.id === 'avc:cursor'));
  for (const row of rows) {
    assert.ok(row.data);
    assert.equal(row.data.navActionId, 'nav.security');
  }
});

test('firmware devices are titled by device name, with the vendor as context', async () => {
  const services = fakeServices({
    firmware: {
      getFwupdDevices: async () => ({
        available: true,
        devices: [{ id: 'abc', name: 'System Firmware', vendor: 'Lenovo', version: '1.2.3' }]
      })
    }
  });
  const rows = await providerFor('Firmware', services).load();

  const firmwareRow = rows[0];
  assert.ok(firmwareRow?.data);
  assert.equal(firmwareRow.title, 'System Firmware');
  assert.equal(firmwareRow.data.deviceId, 'abc');
  assert.match(firmwareRow.subtitle ?? '', /Lenovo/);
});
