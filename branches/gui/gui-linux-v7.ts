import {
  LinuxCatalogView,
  type LinuxCatalogDependencies,
} from './gui-linux-catalog-view.js';

const CONFIG = {
  name: 'Linux V7',
  contentId: 'linux-v7-content',
  selectorPrefix: 'lv7',
  translationPrefix: 'linuxV7',
  subsystemOrder: [
    'proc-syscall', 'perf-tooling', 'ebpf-bcc', 'kernel-tracing', 'systemd-dev',
    'journal-coredump', 'debuggers', 'memory-alloc', 'cgroups-dev', 'namespaces',
    'security-controls', 'sandboxing', 'net-diag', 'net-advanced', 'storage-block',
    'lvm-crypt-dm', 'fs-dev', 'boot-kernel', 'hw-dev', 'containers-pkg',
  ],
  subsystemLabels: {
    'proc-syscall': 'Process & Syscall', 'perf-tooling': 'Kernel Performance (perf)',
    'ebpf-bcc': 'eBPF & BCC', 'kernel-tracing': 'Kernel Tracing',
    'systemd-dev': 'systemd Development', 'journal-coredump': 'Journald & Core Dumps',
    debuggers: 'Debuggers', 'memory-alloc': 'Memory & Allocation',
    'cgroups-dev': 'cgroups Resource Control', namespaces: 'Namespaces & Isolation',
    'security-controls': 'Security Controls', sandboxing: 'Sandboxing Tools',
    'net-diag': 'Networking Diagnostics', 'net-advanced': 'Advanced Networking',
    'storage-block': 'Storage & Block Devices', 'lvm-crypt-dm': 'LVM, Encryption, DM',
    'fs-dev': 'Filesystem Development', 'boot-kernel': 'Boot & Kernel Config',
    'hw-dev': 'Hardware & Devices', 'containers-pkg': 'Containers & Packaging',
  },
  synthesisLabels: { tracing: 'Tracing posture', sandbox: 'Sandbox posture' },
  totalFeatures: 200,
  visiblePerSubsystem: 8,
} as const;

interface LinuxV7Options {
  readonly getLinuxV7Snapshot: LinuxCatalogDependencies['getSnapshot'];
  readonly explainLinuxV7: LinuxCatalogDependencies['explain'];
  readonly notify?: LinuxCatalogDependencies['notify'];
}

export class LinuxV7View extends LinuxCatalogView {
  constructor({ getLinuxV7Snapshot, explainLinuxV7, notify }: LinuxV7Options) {
    super(CONFIG, { getSnapshot: getLinuxV7Snapshot, explain: explainLinuxV7, notify });
  }
}

export default LinuxV7View;
