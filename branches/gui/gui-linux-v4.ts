import {
  LinuxCatalogView,
  type LinuxCatalogDependencies,
} from './gui-linux-catalog-view.js';

const CONFIG = {
  name: 'Linux V4',
  contentId: 'linux-v4-content',
  selectorPrefix: 'lv4',
  translationPrefix: 'linuxV4',
  subsystemOrder: [
    'landlock', 'seccomp', 'immutable-os', 'ptp', 'tls-lifecycle', 'networkd',
    'storage-fabrics', 'nic-offload', 'lsm-stacking', 'ebpf-platform', 'app-behaviour',
  ],
  subsystemLabels: {
    landlock: 'Landlock sandboxing',
    seccomp: 'seccomp-BPF',
    'immutable-os': 'Immutable OS',
    ptp: 'PTP timing',
    'tls-lifecycle': 'TLS lifecycle',
    networkd: 'systemd-networkd',
    'storage-fabrics': 'Storage fabrics',
    'nic-offload': 'NIC offloads',
    'lsm-stacking': 'LSM stacking',
    'ebpf-platform': 'eBPF platform',
    'app-behaviour': 'App behaviour',
  },
  synthesisLabels: {
    sandbox: 'Sandbox posture',
    tls: 'TLS posture',
    timing: 'PTP posture',
    storage: 'Storage fabrics',
  },
  totalFeatures: 110,
  visiblePerSubsystem: 12,
} as const;

interface LinuxV4Options {
  readonly getLinuxV4Snapshot: LinuxCatalogDependencies['getSnapshot'];
  readonly explainLinuxV4: LinuxCatalogDependencies['explain'];
  readonly notify?: LinuxCatalogDependencies['notify'];
}

export class LinuxV4View extends LinuxCatalogView {
  constructor({ getLinuxV4Snapshot, explainLinuxV4, notify }: LinuxV4Options) {
    super(CONFIG, { getSnapshot: getLinuxV4Snapshot, explain: explainLinuxV4, notify });
  }
}

export default LinuxV4View;
