// Module collector registry for linux-v7 (developer tools).
import {
  createModuleCollectors,
  type ServiceOptions,
} from '../linux-deep/module-collectors-factory.js';
import { collectProcSyscallIntelligence } from './proc-syscall-intelligence.js';
import { collectPerfToolingIntelligence } from './perf-tooling-intelligence.js';
import { collectEbpfBccIntelligence } from './ebpf-bcc-intelligence.js';
import { collectKernelTracingIntelligence } from './kernel-tracing-intelligence.js';
import { collectSystemdDevIntelligence } from './systemd-dev-intelligence.js';
import { collectJournalCoredumpIntelligence } from './journal-coredump-intelligence.js';
import { collectDebuggersIntelligence } from './debuggers-intelligence.js';
import { collectMemoryAllocIntelligence } from './memory-alloc-intelligence.js';
import { collectCgroupsDevIntelligence } from './cgroups-dev-intelligence.js';
import { collectNamespacesIntelligence } from './namespaces-intelligence.js';
import { collectSecurityControlsIntelligence } from './security-controls-intelligence.js';
import { collectSandboxingIntelligence } from './sandboxing-intelligence.js';
import { collectNetDiagIntelligence } from './net-diag-intelligence.js';
import { collectNetAdvancedIntelligence } from './net-advanced-intelligence.js';
import { collectStorageBlockIntelligence } from './storage-block-intelligence.js';
import { collectLvmCryptDmIntelligence } from './lvm-crypt-dm-intelligence.js';
import { collectFsDevIntelligence } from './fs-dev-intelligence.js';
import { collectBootKernelIntelligence } from './boot-kernel-intelligence.js';
import { collectHwDevIntelligence } from './hw-dev-intelligence.js';
import { collectContainersPkgIntelligence } from './containers-pkg-intelligence.js';

export type { ServiceOptions };

/** Frozen developer-tooling module collectors for the V7 orchestrator. */
export const MODULE_COLLECTORS = createModuleCollectors([
  ['proc-syscall', collectProcSyscallIntelligence],
  ['perf-tooling', collectPerfToolingIntelligence],
  ['ebpf-bcc', collectEbpfBccIntelligence],
  ['kernel-tracing', collectKernelTracingIntelligence],
  ['systemd-dev', collectSystemdDevIntelligence],
  ['journal-coredump', collectJournalCoredumpIntelligence],
  ['debuggers', collectDebuggersIntelligence],
  ['memory-alloc', collectMemoryAllocIntelligence],
  ['cgroups-dev', collectCgroupsDevIntelligence],
  ['namespaces', collectNamespacesIntelligence],
  ['security-controls', collectSecurityControlsIntelligence],
  ['sandboxing', collectSandboxingIntelligence],
  ['net-diag', collectNetDiagIntelligence],
  ['net-advanced', collectNetAdvancedIntelligence],
  ['storage-block', collectStorageBlockIntelligence],
  ['lvm-crypt-dm', collectLvmCryptDmIntelligence],
  ['fs-dev', collectFsDevIntelligence],
  ['boot-kernel', collectBootKernelIntelligence],
  ['hw-dev', collectHwDevIntelligence],
  ['containers-pkg', collectContainersPkgIntelligence],
]);
