import assert from 'node:assert/strict';
import test from 'node:test';
import { SUBSYSTEMS, LINUX_V7_FEATURES } from '../branches/shared/linux-v7/feature-catalog.js';
import type { LinuxV7Subsystem } from '../branches/shared/linux-v7/feature-catalog.js';
import { collectProcSyscallIntelligence } from '../branches/shared/linux-v7/proc-syscall-intelligence.js';
import { collectPerfToolingIntelligence } from '../branches/shared/linux-v7/perf-tooling-intelligence.js';
import { collectEbpfBccIntelligence } from '../branches/shared/linux-v7/ebpf-bcc-intelligence.js';
import { collectKernelTracingIntelligence } from '../branches/shared/linux-v7/kernel-tracing-intelligence.js';
import { collectSystemdDevIntelligence } from '../branches/shared/linux-v7/systemd-dev-intelligence.js';
import { collectJournalCoredumpIntelligence } from '../branches/shared/linux-v7/journal-coredump-intelligence.js';
import { collectDebuggersIntelligence } from '../branches/shared/linux-v7/debuggers-intelligence.js';
import { collectMemoryAllocIntelligence } from '../branches/shared/linux-v7/memory-alloc-intelligence.js';
import { collectCgroupsDevIntelligence } from '../branches/shared/linux-v7/cgroups-dev-intelligence.js';
import { collectNamespacesIntelligence } from '../branches/shared/linux-v7/namespaces-intelligence.js';
import { collectSecurityControlsIntelligence } from '../branches/shared/linux-v7/security-controls-intelligence.js';
import { collectSandboxingIntelligence } from '../branches/shared/linux-v7/sandboxing-intelligence.js';
import { collectNetDiagIntelligence } from '../branches/shared/linux-v7/net-diag-intelligence.js';
import { collectNetAdvancedIntelligence } from '../branches/shared/linux-v7/net-advanced-intelligence.js';
import { collectStorageBlockIntelligence } from '../branches/shared/linux-v7/storage-block-intelligence.js';
import { collectLvmCryptDmIntelligence } from '../branches/shared/linux-v7/lvm-crypt-dm-intelligence.js';
import { collectFsDevIntelligence } from '../branches/shared/linux-v7/fs-dev-intelligence.js';
import { collectBootKernelIntelligence } from '../branches/shared/linux-v7/boot-kernel-intelligence.js';
import { collectHwDevIntelligence } from '../branches/shared/linux-v7/hw-dev-intelligence.js';
import { collectContainersPkgIntelligence } from '../branches/shared/linux-v7/containers-pkg-intelligence.js';

const COLLECTORS: ReadonlyArray<readonly [LinuxV7Subsystem, number, number, () => Promise<{
  readonly available: boolean;
  readonly features: Record<number, {
    readonly status: string;
    readonly data: unknown;
    readonly narrative: string;
    readonly recommendations: readonly string[];
  }>;
}>]> = [
  ['proc-syscall', 1, 10, collectProcSyscallIntelligence],
  ['perf-tooling', 11, 20, collectPerfToolingIntelligence],
  ['ebpf-bcc', 21, 30, collectEbpfBccIntelligence],
  ['kernel-tracing', 31, 40, collectKernelTracingIntelligence],
  ['systemd-dev', 41, 50, collectSystemdDevIntelligence],
  ['journal-coredump', 51, 60, collectJournalCoredumpIntelligence],
  ['debuggers', 61, 70, collectDebuggersIntelligence],
  ['memory-alloc', 71, 80, collectMemoryAllocIntelligence],
  ['cgroups-dev', 81, 90, collectCgroupsDevIntelligence],
  ['namespaces', 91, 100, collectNamespacesIntelligence],
  ['security-controls', 101, 110, collectSecurityControlsIntelligence],
  ['sandboxing', 111, 120, collectSandboxingIntelligence],
  ['net-diag', 121, 130, collectNetDiagIntelligence],
  ['net-advanced', 131, 140, collectNetAdvancedIntelligence],
  ['storage-block', 141, 150, collectStorageBlockIntelligence],
  ['lvm-crypt-dm', 151, 160, collectLvmCryptDmIntelligence],
  ['fs-dev', 161, 170, collectFsDevIntelligence],
  ['boot-kernel', 171, 180, collectBootKernelIntelligence],
  ['hw-dev', 181, 190, collectHwDevIntelligence],
  ['containers-pkg', 191, 200, collectContainersPkgIntelligence],
];

test('20 collectors for 20 subsystems', () => {
  assert.equal(COLLECTORS.length, 20);
  assert.equal(SUBSYSTEMS.length, 20);
});

for (const [key, start, end, collect] of COLLECTORS) {
  test(`collector ${key} emits ${start}–${end}`, async () => {
    const result = await collect();
    for (let id = start; id <= end; id += 1) {
      const f = result.features[id];
      assert.ok(f, `${key} missing ${id}`);
      assert.ok(['ok', 'info', 'warning', 'error', 'unavailable'].includes(f.status));
      assert.ok(typeof f.narrative === 'string' && f.narrative.length > 0);
      assert.ok(Array.isArray(f.recommendations));
    }
  });
}

test('anchor titles match master list', () => {
  const want = {
    1: 'strace Explorer', 11: 'perf stat Dashboard', 21: 'bpftrace Script Runner',
    31: 'tracefs Browser', 41: 'systemctl Service Manager', 51: 'journalctl Query Builder',
    61: 'GDB Session Manager', 71: 'smem Dashboard', 81: 'cgroup v2 Tree Viewer',
    91: 'Namespace Inventory', 101: 'Capability Inspector', 111: 'Bubblewrap Profile Builder',
    121: 'iproute2 Frontend', 131: 'XDP Program Manager', 141: 'lsblk Topology Viewer',
    151: 'LVM Volume Designer', 161: 'findmnt Mount Explorer', 171: 'dmesg Timeline Viewer',
    181: 'udevadm Event Monitor', 191: 'Podman Integration',
  };
  for (const [id, title] of Object.entries(want)) {
    assert.equal(LINUX_V7_FEATURES.find(f => f.id === Number(id))?.title, title);
  }
});
