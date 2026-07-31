// Catalog of 204 Linux v3 diagnostics features (V3 brainstorm — zero overlap with V1/V2).

const SUBSYSTEMS = Object.freeze([
  "architecture",
  "container-oci",
  "dns",
  "kernel-modules",
  "memory-compression",
  "cgroup-governance",
  "power-deep",
  "luks-tpm",
  "homed-user",
  "xdp-ebpf",
  "filesystem-deep",
  "hardware-driver",
  "backup-recovery",
  "developer-toolchain",
  "qol-enhancements",
  "emerging-forward",
  "cross-subsystem-v3"
] as const);
export type LinuxV3Subsystem = typeof SUBSYSTEMS[number];
export type LinuxV3FeatureComplexity = 'low' | 'medium' | 'high';
export interface LinuxV3FeatureMeta {
  readonly id: number;
  readonly subsystem: LinuxV3Subsystem;
  readonly title: string;
  readonly complexity: LinuxV3FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: string;
  readonly collector: string;
}

type FeatArgs = {
  readonly id: number;
  readonly subsystem: LinuxV3Subsystem;
  readonly title: string;
  readonly complexity: LinuxV3FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: string;
  readonly collector: string;
};

function feat({ id, subsystem, title, complexity, interfaces, moduleKey, collector }: FeatArgs): LinuxV3FeatureMeta {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204,
]));

export const LINUX_V3_FEATURES: readonly LinuxV3FeatureMeta[] = Object.freeze([
  feat({ id: 1, subsystem: 'architecture', title: 'Plugin Host Architecture', complexity: 'high', interfaces: ['plugin-host'], moduleKey: 'undefined', collector: 'plugin-host' }),
  feat({ id: 2, subsystem: 'architecture', title: 'Declarative Feature Manifest', complexity: 'medium', interfaces: ['feature-manifest'], moduleKey: 'undefined', collector: 'feature-manifest' }),
  feat({ id: 3, subsystem: 'architecture', title: 'Async Background Polling Engine', complexity: 'high', interfaces: ['poll-manager'], moduleKey: 'undefined', collector: 'poll-manager' }),
  feat({ id: 4, subsystem: 'architecture', title: 'Unified Data Bus (D-Bus + Local Socket)', complexity: 'high', interfaces: ['data-bus'], moduleKey: 'undefined', collector: 'data-bus' }),
  feat({ id: 5, subsystem: 'architecture', title: 'Persistent State Store', complexity: 'medium', interfaces: ['json-db'], moduleKey: 'undefined', collector: 'json-db' }),
  feat({ id: 6, subsystem: 'architecture', title: 'Rule Engine with Natural Language Conditions', complexity: 'high', interfaces: ['rule-engine'], moduleKey: 'undefined', collector: 'rule-engine' }),
  feat({ id: 7, subsystem: 'architecture', title: 'Session Replay Recorder', complexity: 'high', interfaces: ['metric-history'], moduleKey: 'undefined', collector: 'metric-history' }),
  feat({ id: 8, subsystem: 'architecture', title: 'Profile System', complexity: 'medium', interfaces: ['named-profiles'], moduleKey: 'undefined', collector: 'named-profiles' }),
  feat({ id: 9, subsystem: 'architecture', title: 'Distro Abstraction Layer', complexity: 'medium', interfaces: ['distro-abstraction'], moduleKey: 'undefined', collector: 'distro-abstraction' }),
  feat({ id: 10, subsystem: 'architecture', title: 'Remote Target Mode', complexity: 'high', interfaces: ['ssh-remote'], moduleKey: 'undefined', collector: 'ssh-remote' }),
  feat({ id: 11, subsystem: 'architecture', title: 'Change Log & Undo Stack', complexity: 'high', interfaces: ['action-log'], moduleKey: 'undefined', collector: 'action-log' }),
  feat({ id: 12, subsystem: 'architecture', title: 'Conflict Detector', complexity: 'medium', interfaces: ['conflict-detector'], moduleKey: 'undefined', collector: 'conflict-detector' }),
  feat({ id: 13, subsystem: 'architecture', title: 'Contextual Help System (Grok-powered)', complexity: 'high', interfaces: ['explain'], moduleKey: 'undefined', collector: 'explain' }),
  feat({ id: 14, subsystem: 'architecture', title: 'Diagnostic Workflow Engine', complexity: 'high', interfaces: ['playbooks'], moduleKey: 'undefined', collector: 'playbooks' }),
  feat({ id: 15, subsystem: 'architecture', title: 'Export & Share', complexity: 'low', interfaces: ['session-export'], moduleKey: 'undefined', collector: 'session-export' }),
  feat({ id: 16, subsystem: 'architecture', title: 'Notification Centre', complexity: 'medium', interfaces: ['notify-service'], moduleKey: 'undefined', collector: 'notify-service' }),
  feat({ id: 17, subsystem: 'architecture', title: 'CLI Companion Mode', complexity: 'medium', interfaces: ['headless-api'], moduleKey: 'undefined', collector: 'headless-api' }),
  feat({ id: 18, subsystem: 'architecture', title: 'Accessibility Engine', complexity: 'medium', interfaces: ['a11y'], moduleKey: 'undefined', collector: 'a11y' }),
  feat({ id: 19, subsystem: 'architecture', title: 'Multi-Instance Dashboard Grid', complexity: 'low', interfaces: ['dashboard-grid'], moduleKey: 'undefined', collector: 'dashboard-grid' }),
  feat({ id: 20, subsystem: 'architecture', title: 'Health Score API Aggregator', complexity: 'high', interfaces: ['health-score'], moduleKey: 'undefined', collector: 'health-score' }),
  feat({ id: 21, subsystem: 'container-oci', title: 'Quadlet File Wizard', complexity: 'medium', interfaces: ['quadlet'], moduleKey: 'undefined', collector: 'quadlet' }),
  feat({ id: 22, subsystem: 'container-oci', title: 'Rootless Container UID/GID Map Inspector', complexity: 'low', interfaces: ['subuid'], moduleKey: 'undefined', collector: 'subuid' }),
  feat({ id: 23, subsystem: 'container-oci', title: 'Container Auto-Update Status Panel', complexity: 'low', interfaces: ['podman-auto-update'], moduleKey: 'undefined', collector: 'podman-auto-update' }),
  feat({ id: 24, subsystem: 'container-oci', title: 'docker-compose to Quadlet Migrator', complexity: 'medium', interfaces: ['podlet'], moduleKey: 'undefined', collector: 'podlet' }),
  feat({ id: 25, subsystem: 'container-oci', title: 'Image Vulnerability Scanner', complexity: 'medium', interfaces: ['trivy'], moduleKey: 'undefined', collector: 'trivy' }),
  feat({ id: 26, subsystem: 'container-oci', title: 'OCI Image Layer Analyser', complexity: 'medium', interfaces: ['skopeo'], moduleKey: 'undefined', collector: 'skopeo' }),
  feat({ id: 27, subsystem: 'container-oci', title: 'Registry Mirror Configurator', complexity: 'medium', interfaces: ['registries.conf'], moduleKey: 'undefined', collector: 'registries.conf' }),
  feat({ id: 28, subsystem: 'container-oci', title: 'Container Network Topology Viewer', complexity: 'medium', interfaces: ['podman-network'], moduleKey: 'undefined', collector: 'podman-network' }),
  feat({ id: 29, subsystem: 'container-oci', title: 'Rootless Networking Advisor', complexity: 'low', interfaces: ['ip_unprivileged_port_start'], moduleKey: 'undefined', collector: 'ip_unprivileged_port_start' }),
  feat({ id: 30, subsystem: 'container-oci', title: 'Container linger State Manager', complexity: 'low', interfaces: ['loginctl-linger'], moduleKey: 'undefined', collector: 'loginctl-linger' }),
  feat({ id: 31, subsystem: 'container-oci', title: 'Buildah Containerfile Lint', complexity: 'medium', interfaces: ['buildah'], moduleKey: 'undefined', collector: 'buildah' }),
  feat({ id: 32, subsystem: 'container-oci', title: 'Skopeo Image Sync Planner', complexity: 'medium', interfaces: ['skopeo-sync'], moduleKey: 'undefined', collector: 'skopeo-sync' }),
  feat({ id: 33, subsystem: 'container-oci', title: 'Container Escape Surface Checker', complexity: 'low', interfaces: ['podman-inspect'], moduleKey: 'undefined', collector: 'podman-inspect' }),
  feat({ id: 34, subsystem: 'container-oci', title: 'Pod Health Check Monitor', complexity: 'low', interfaces: ['healthcheck'], moduleKey: 'undefined', collector: 'healthcheck' }),
  feat({ id: 35, subsystem: 'container-oci', title: 'Container Resource Overcommit Auditor', complexity: 'low', interfaces: ['podman-stats'], moduleKey: 'undefined', collector: 'podman-stats' }),
  feat({ id: 36, subsystem: 'container-oci', title: 'OCI Secret Manager', complexity: 'medium', interfaces: ['podman-secret'], moduleKey: 'undefined', collector: 'podman-secret' }),
  feat({ id: 37, subsystem: 'container-oci', title: 'Container Log Aggregator', complexity: 'medium', interfaces: ['podman-logs'], moduleKey: 'undefined', collector: 'podman-logs' }),
  feat({ id: 38, subsystem: 'container-oci', title: 'containerd 2.0 Runtime Panel', complexity: 'medium', interfaces: ['containerd'], moduleKey: 'undefined', collector: 'containerd' }),
  feat({ id: 39, subsystem: 'dns', title: 'DNS Resolution Pipeline Map', complexity: 'low', interfaces: ['resolvectl'], moduleKey: 'undefined', collector: 'resolvectl' }),
  feat({ id: 40, subsystem: 'dns', title: 'DoT / DoH Enabler Wizard', complexity: 'medium', interfaces: ['resolved.conf'], moduleKey: 'undefined', collector: 'resolved.conf' }),
  feat({ id: 41, subsystem: 'dns', title: 'dnscrypt-proxy Deployer', complexity: 'medium', interfaces: ['dnscrypt-proxy'], moduleKey: 'undefined', collector: 'dnscrypt-proxy' }),
  feat({ id: 42, subsystem: 'dns', title: 'Split DNS Domain Router', complexity: 'medium', interfaces: ['resolvectl-domain'], moduleKey: 'undefined', collector: 'resolvectl-domain' }),
  feat({ id: 43, subsystem: 'dns', title: 'DNSSEC Validation Status Panel', complexity: 'medium', interfaces: ['dig-dnssec'], moduleKey: 'undefined', collector: 'dig-dnssec' }),
  feat({ id: 44, subsystem: 'dns', title: 'DNS Leak Test Runner', complexity: 'medium', interfaces: ['leak-test'], moduleKey: 'undefined', collector: 'leak-test' }),
  feat({ id: 45, subsystem: 'dns', title: 'mDNS / Avahi Scope Controller', complexity: 'low', interfaces: ['avahi'], moduleKey: 'undefined', collector: 'avahi' }),
  feat({ id: 46, subsystem: 'dns', title: 'LLMNR Disabler', complexity: 'low', interfaces: ['llmnr'], moduleKey: 'undefined', collector: 'llmnr' }),
  feat({ id: 47, subsystem: 'dns', title: 'DNS Cache Flush & Statistics Panel', complexity: 'low', interfaces: ['resolvectl-statistics'], moduleKey: 'undefined', collector: 'resolvectl-statistics' }),
  feat({ id: 48, subsystem: 'dns', title: 'Local DNS Override Editor', complexity: 'low', interfaces: ['etc-hosts'], moduleKey: 'undefined', collector: 'etc-hosts' }),
  feat({ id: 49, subsystem: 'kernel-modules', title: 'Loaded Module Catalogue', complexity: 'low', interfaces: ['lsmod'], moduleKey: 'undefined', collector: 'lsmod' }),
  feat({ id: 50, subsystem: 'kernel-modules', title: 'Module Blacklist Manager', complexity: 'medium', interfaces: ['modprobe.d'], moduleKey: 'undefined', collector: 'modprobe.d' }),
  feat({ id: 51, subsystem: 'kernel-modules', title: 'Module Security Audit', complexity: 'medium', interfaces: ['modinfo-sig'], moduleKey: 'undefined', collector: 'modinfo-sig' }),
  feat({ id: 52, subsystem: 'kernel-modules', title: 'DKMS Status Dashboard', complexity: 'low', interfaces: ['dkms'], moduleKey: 'undefined', collector: 'dkms' }),
  feat({ id: 53, subsystem: 'kernel-modules', title: 'ModuleJail Minimal Profile Generator', complexity: 'medium', interfaces: ['lsmod-jail'], moduleKey: 'undefined', collector: 'lsmod-jail' }),
  feat({ id: 54, subsystem: 'kernel-modules', title: 'Module Parameter Editor', complexity: 'medium', interfaces: ['sysfs-parameters'], moduleKey: 'undefined', collector: 'sysfs-parameters' }),
  feat({ id: 55, subsystem: 'kernel-modules', title: 'Load-at-Boot Module Organiser', complexity: 'low', interfaces: ['modules-load.d'], moduleKey: 'undefined', collector: 'modules-load.d' }),
  feat({ id: 56, subsystem: 'kernel-modules', title: 'Module Dependency Graph', complexity: 'medium', interfaces: ['modprobe-depends'], moduleKey: 'undefined', collector: 'modprobe-depends' }),
  feat({ id: 57, subsystem: 'kernel-modules', title: 'modules_disabled Lockdown Advisor', complexity: 'low', interfaces: ['modules_disabled'], moduleKey: 'undefined', collector: 'modules_disabled' }),
  feat({ id: 58, subsystem: 'kernel-modules', title: 'Module Signing Workflow', complexity: 'high', interfaces: ['mokutil'], moduleKey: 'undefined', collector: 'mokutil' }),
  feat({ id: 59, subsystem: 'memory-compression', title: 'zram vs zswap Decision Advisor', complexity: 'low', interfaces: ['zram-zswap'], moduleKey: 'undefined', collector: 'zram-zswap' }),
  feat({ id: 60, subsystem: 'memory-compression', title: 'zram Device Manager', complexity: 'low', interfaces: ['zramctl'], moduleKey: 'undefined', collector: 'zramctl' }),
  feat({ id: 61, subsystem: 'memory-compression', title: 'zswap Pool Inspector', complexity: 'medium', interfaces: ['zswap-debug'], moduleKey: 'undefined', collector: 'zswap-debug' }),
  feat({ id: 62, subsystem: 'memory-compression', title: 'Compression Algorithm Benchmarker', complexity: 'high', interfaces: ['zram-algo'], moduleKey: 'undefined', collector: 'zram-algo' }),
  feat({ id: 63, subsystem: 'memory-compression', title: 'Swap Priority Stack Visualiser', complexity: 'low', interfaces: ['swapon'], moduleKey: 'undefined', collector: 'swapon' }),
  feat({ id: 64, subsystem: 'memory-compression', title: 'swappiness Tuner with Impact Preview', complexity: 'low', interfaces: ['swappiness'], moduleKey: 'undefined', collector: 'swappiness' }),
  feat({ id: 65, subsystem: 'memory-compression', title: 'GPU VRAM as Swap Advisor', complexity: 'high', interfaces: ['nbd-vram'], moduleKey: 'undefined', collector: 'nbd-vram' }),
  feat({ id: 66, subsystem: 'memory-compression', title: 'Memory Tier Latency Map', complexity: 'high', interfaces: ['mlc'], moduleKey: 'undefined', collector: 'mlc' }),
  feat({ id: 67, subsystem: 'memory-compression', title: 'Swap File Creator & Safety Checker', complexity: 'medium', interfaces: ['swap-file'], moduleKey: 'undefined', collector: 'swap-file' }),
  feat({ id: 68, subsystem: 'memory-compression', title: 'OOM Protection Priority List', complexity: 'low', interfaces: ['oom_score_adj'], moduleKey: 'undefined', collector: 'oom_score_adj' }),
  feat({ id: 69, subsystem: 'cgroup-governance', title: 'cgroup v2 Tree Navigator', complexity: 'medium', interfaces: ['cgroupfs'], moduleKey: 'undefined', collector: 'cgroupfs' }),
  feat({ id: 70, subsystem: 'cgroup-governance', title: 'Systemd Slice Resource Planner', complexity: 'medium', interfaces: ['systemd-slice'], moduleKey: 'undefined', collector: 'systemd-slice' }),
  feat({ id: 71, subsystem: 'cgroup-governance', title: 'Service Resource Quota Enforcer', complexity: 'medium', interfaces: ['systemd-dropin'], moduleKey: 'undefined', collector: 'systemd-dropin' }),
  feat({ id: 72, subsystem: 'cgroup-governance', title: 'cgroup Controller Availability Map', complexity: 'low', interfaces: ['subtree_control'], moduleKey: 'undefined', collector: 'subtree_control' }),
  feat({ id: 73, subsystem: 'cgroup-governance', title: 'Memory Pressure Threshold Alerter', complexity: 'medium', interfaces: ['psi-memory'], moduleKey: 'undefined', collector: 'psi-memory' }),
  feat({ id: 74, subsystem: 'cgroup-governance', title: 'CPU Throttle Root-Cause Finder', complexity: 'medium', interfaces: ['cpu.stat'], moduleKey: 'undefined', collector: 'cpu.stat' }),
  feat({ id: 75, subsystem: 'cgroup-governance', title: 'Delegation Safety Checker', complexity: 'low', interfaces: ['delegate'], moduleKey: 'undefined', collector: 'delegate' }),
  feat({ id: 76, subsystem: 'cgroup-governance', title: 'systemd-run Scoped Resource Enforcer', complexity: 'low', interfaces: ['systemd-run'], moduleKey: 'undefined', collector: 'systemd-run' }),
  feat({ id: 77, subsystem: 'cgroup-governance', title: 'Per-User Resource Budget Manager', complexity: 'medium', interfaces: ['user-slice'], moduleKey: 'undefined', collector: 'user-slice' }),
  feat({ id: 78, subsystem: 'cgroup-governance', title: 'cgroup Migration Tool', complexity: 'low', interfaces: ['cgroup.procs'], moduleKey: 'undefined', collector: 'cgroup.procs' }),
  feat({ id: 79, subsystem: 'power-deep', title: 'Power Consumption Breakdown by Subsystem', complexity: 'medium', interfaces: ['rapl'], moduleKey: 'undefined', collector: 'rapl' }),
  feat({ id: 80, subsystem: 'power-deep', title: 'TLP vs auto-cpufreq Conflict Detector', complexity: 'low', interfaces: ['tlp-conflict'], moduleKey: 'undefined', collector: 'tlp-conflict' }),
  feat({ id: 81, subsystem: 'power-deep', title: 'tuned Profile Selector', complexity: 'low', interfaces: ['tuned-adm'], moduleKey: 'undefined', collector: 'tuned-adm' }),
  feat({ id: 82, subsystem: 'power-deep', title: 'EFI Runtime Service Power State Checker', complexity: 'medium', interfaces: ['acpi-efi'], moduleKey: 'undefined', collector: 'acpi-efi' }),
  feat({ id: 83, subsystem: 'power-deep', title: 'PSR / Panel Self-Refresh Monitor', complexity: 'medium', interfaces: ['i915-psr'], moduleKey: 'undefined', collector: 'i915-psr' }),
  feat({ id: 84, subsystem: 'power-deep', title: 'IRQ Migration to Efficiency Cores', complexity: 'medium', interfaces: ['smp_affinity'], moduleKey: 'undefined', collector: 'smp_affinity' }),
  feat({ id: 85, subsystem: 'power-deep', title: 'Wake Lock Monitor', complexity: 'low', interfaces: ['wake_lock'], moduleKey: 'undefined', collector: 'wake_lock' }),
  feat({ id: 86, subsystem: 'power-deep', title: 'Battery Discharge Rate Tracker', complexity: 'medium', interfaces: ['upower'], moduleKey: 'undefined', collector: 'upower' }),
  feat({ id: 87, subsystem: 'power-deep', title: 'PCIe LTR Advisor', complexity: 'medium', interfaces: ['setpci-ltr'], moduleKey: 'undefined', collector: 'setpci-ltr' }),
  feat({ id: 88, subsystem: 'power-deep', title: 'Charge Threshold Persistence Validator', complexity: 'low', interfaces: ['charge-threshold'], moduleKey: 'undefined', collector: 'charge-threshold' }),
  feat({ id: 89, subsystem: 'power-deep', title: 'CPU Frequency Scaling Live Chart', complexity: 'low', interfaces: ['cpufreq'], moduleKey: 'undefined', collector: 'cpufreq' }),
  feat({ id: 90, subsystem: 'power-deep', title: 'S0ix / Modern Standby Debugger', complexity: 'high', interfaces: ['pmc_core'], moduleKey: 'undefined', collector: 'pmc_core' }),
  feat({ id: 91, subsystem: 'luks-tpm', title: 'LUKS Volume Inventory', complexity: 'low', interfaces: ['cryptsetup'], moduleKey: 'undefined', collector: 'cryptsetup' }),
  feat({ id: 92, subsystem: 'luks-tpm', title: 'TPM2 PCR Binding Wizard', complexity: 'high', interfaces: ['systemd-cryptenroll'], moduleKey: 'undefined', collector: 'systemd-cryptenroll' }),
  feat({ id: 93, subsystem: 'luks-tpm', title: 'LUKS Header Backup Automator', complexity: 'medium', interfaces: ['luksHeaderBackup'], moduleKey: 'undefined', collector: 'luksHeaderBackup' }),
  feat({ id: 94, subsystem: 'luks-tpm', title: 'Key Slot Rotation Workflow', complexity: 'medium', interfaces: ['luksAddKey'], moduleKey: 'undefined', collector: 'luksAddKey' }),
  feat({ id: 95, subsystem: 'luks-tpm', title: 'Clevis Pin Status Panel', complexity: 'medium', interfaces: ['clevis'], moduleKey: 'undefined', collector: 'clevis' }),
  feat({ id: 96, subsystem: 'luks-tpm', title: 'Encrypted Swap Safety Auditor', complexity: 'low', interfaces: ['crypttab'], moduleKey: 'undefined', collector: 'crypttab' }),
  feat({ id: 97, subsystem: 'luks-tpm', title: 'FIDO2 Hardware Key LUKS Enroller', complexity: 'high', interfaces: ['fido2'], moduleKey: 'undefined', collector: 'fido2' }),
  feat({ id: 98, subsystem: 'luks-tpm', title: 'systemd-homed Portable Home Inspector', complexity: 'medium', interfaces: ['homectl'], moduleKey: 'undefined', collector: 'homectl' }),
  feat({ id: 99, subsystem: 'homed-user', title: 'Traditional vs homed User Comparison', complexity: 'low', interfaces: ['homectl-list'], moduleKey: 'undefined', collector: 'homectl-list' }),
  feat({ id: 100, subsystem: 'homed-user', title: 'homed User Resource Limits Editor', complexity: 'medium', interfaces: ['homectl-update'], moduleKey: 'undefined', collector: 'homectl-update' }),
  feat({ id: 101, subsystem: 'homed-user', title: 'Account Inactivity Audit', complexity: 'low', interfaces: ['lastlog'], moduleKey: 'undefined', collector: 'lastlog' }),
  feat({ id: 102, subsystem: 'homed-user', title: 'Stale Home Directory Detector', complexity: 'low', interfaces: ['find-home'], moduleKey: 'undefined', collector: 'find-home' }),
  feat({ id: 103, subsystem: 'homed-user', title: 'Sudoers Risk Analyser', complexity: 'medium', interfaces: ['sudoers'], moduleKey: 'undefined', collector: 'sudoers' }),
  feat({ id: 104, subsystem: 'homed-user', title: 'Service Account Audit', complexity: 'low', interfaces: ['passwd-shell'], moduleKey: 'undefined', collector: 'passwd-shell' }),
  feat({ id: 105, subsystem: 'homed-user', title: 'Password Shadow Integrity Checker', complexity: 'low', interfaces: ['pwck'], moduleKey: 'undefined', collector: 'pwck' }),
  feat({ id: 106, subsystem: 'homed-user', title: 'User Namespace Depth Inspector', complexity: 'low', interfaces: ['max_user_namespaces'], moduleKey: 'undefined', collector: 'max_user_namespaces' }),
  feat({ id: 107, subsystem: 'xdp-ebpf', title: 'XDP Program Inventory', complexity: 'low', interfaces: ['bpftool-net'], moduleKey: 'undefined', collector: 'bpftool-net' }),
  feat({ id: 108, subsystem: 'xdp-ebpf', title: 'TC BPF Filter Inspector', complexity: 'medium', interfaces: ['tc-filter'], moduleKey: 'undefined', collector: 'tc-filter' }),
  feat({ id: 109, subsystem: 'xdp-ebpf', title: 'eBPF Map Browser', complexity: 'medium', interfaces: ['bpftool-map'], moduleKey: 'undefined', collector: 'bpftool-map' }),
  feat({ id: 110, subsystem: 'xdp-ebpf', title: 'BPF Program Security Checker', complexity: 'medium', interfaces: ['bpftool-prog'], moduleKey: 'undefined', collector: 'bpftool-prog' }),
  feat({ id: 111, subsystem: 'xdp-ebpf', title: 'eBPF Network Monitoring Session', complexity: 'high', interfaces: ['bcc'], moduleKey: 'undefined', collector: 'bcc' }),
  feat({ id: 112, subsystem: 'xdp-ebpf', title: 'Socket eBPF (sk_msg / sk_skb) Viewer', complexity: 'medium', interfaces: ['sockmap'], moduleKey: 'undefined', collector: 'sockmap' }),
  feat({ id: 113, subsystem: 'xdp-ebpf', title: 'XDP Drop Rate Counter', complexity: 'medium', interfaces: ['xdp-stats'], moduleKey: 'undefined', collector: 'xdp-stats' }),
  feat({ id: 114, subsystem: 'xdp-ebpf', title: 'Kernel Networking Feature Matrix', complexity: 'low', interfaces: ['boot-config'], moduleKey: 'undefined', collector: 'boot-config' }),
  feat({ id: 115, subsystem: 'xdp-ebpf', title: 'KTLS Enablement Advisor', complexity: 'medium', interfaces: ['ktls'], moduleKey: 'undefined', collector: 'ktls' }),
  feat({ id: 116, subsystem: 'xdp-ebpf', title: 'Packet Capture Session Manager', complexity: 'medium', interfaces: ['tcpdump'], moduleKey: 'undefined', collector: 'tcpdump' }),
  feat({ id: 117, subsystem: 'filesystem-deep', title: 'BTRFS Subvolume Manager', complexity: 'medium', interfaces: ['btrfs-subvol'], moduleKey: 'undefined', collector: 'btrfs-subvol' }),
  feat({ id: 118, subsystem: 'filesystem-deep', title: 'BTRFS Send/Receive Backup Planner', complexity: 'medium', interfaces: ['btrfs-send'], moduleKey: 'undefined', collector: 'btrfs-send' }),
  feat({ id: 119, subsystem: 'filesystem-deep', title: 'ext4 Feature Flag Inspector', complexity: 'low', interfaces: ['tune2fs'], moduleKey: 'undefined', collector: 'tune2fs' }),
  feat({ id: 120, subsystem: 'filesystem-deep', title: 'fscrypt Directory Encryption Manager', complexity: 'medium', interfaces: ['fscrypt'], moduleKey: 'undefined', collector: 'fscrypt' }),
  feat({ id: 121, subsystem: 'filesystem-deep', title: 'tmpfs Sizing Auditor', complexity: 'low', interfaces: ['tmpfs'], moduleKey: 'undefined', collector: 'tmpfs' }),
  feat({ id: 122, subsystem: 'filesystem-deep', title: 'Filesystem Mount Option Security Auditor', complexity: 'low', interfaces: ['findmnt'], moduleKey: 'undefined', collector: 'findmnt' }),
  feat({ id: 123, subsystem: 'filesystem-deep', title: 'NFS Client Performance Tuner', complexity: 'low', interfaces: ['nfs-mounts'], moduleKey: 'undefined', collector: 'nfs-mounts' }),
  feat({ id: 124, subsystem: 'filesystem-deep', title: 'OverlayFS Layer Inspector', complexity: 'medium', interfaces: ['overlay'], moduleKey: 'undefined', collector: 'overlay' }),
  feat({ id: 125, subsystem: 'filesystem-deep', title: 'Filesystem Latency Distribution', complexity: 'high', interfaces: ['bpftrace-vfs'], moduleKey: 'undefined', collector: 'bpftrace-vfs' }),
  feat({ id: 126, subsystem: 'filesystem-deep', title: 'Journal Commit Interval Tuner', complexity: 'low', interfaces: ['ext4-commit'], moduleKey: 'undefined', collector: 'ext4-commit' }),
  feat({ id: 127, subsystem: 'hardware-driver', title: 'PCI Express Link State Inspector', complexity: 'medium', interfaces: ['aspm'], moduleKey: 'undefined', collector: 'aspm' }),
  feat({ id: 128, subsystem: 'hardware-driver', title: 'Driver Version & Update Tracker', complexity: 'medium', interfaces: ['modinfo-version'], moduleKey: 'undefined', collector: 'modinfo-version' }),
  feat({ id: 129, subsystem: 'hardware-driver', title: 'USB Device Power State Manager', complexity: 'medium', interfaces: ['usb-power'], moduleKey: 'undefined', collector: 'usb-power' }),
  feat({ id: 130, subsystem: 'hardware-driver', title: 'Thunderbolt / USB4 Security Level Panel', complexity: 'medium', interfaces: ['boltctl'], moduleKey: 'undefined', collector: 'boltctl' }),
  feat({ id: 131, subsystem: 'hardware-driver', title: 'Persistent Device Naming Rule Editor', complexity: 'medium', interfaces: ['udev-rules'], moduleKey: 'undefined', collector: 'udev-rules' }),
  feat({ id: 132, subsystem: 'hardware-driver', title: 'udev Rule Tester', complexity: 'medium', interfaces: ['udevadm-test'], moduleKey: 'undefined', collector: 'udevadm-test' }),
  feat({ id: 133, subsystem: 'hardware-driver', title: 'DRM/KMS Display Pipeline Inspector', complexity: 'medium', interfaces: ['drm_info'], moduleKey: 'undefined', collector: 'drm_info' }),
  feat({ id: 134, subsystem: 'hardware-driver', title: 'GPU Performance State Manager', complexity: 'medium', interfaces: ['gpu-pstate'], moduleKey: 'undefined', collector: 'gpu-pstate' }),
  feat({ id: 135, subsystem: 'hardware-driver', title: 'Input Device Calibration Panel', complexity: 'medium', interfaces: ['libinput'], moduleKey: 'undefined', collector: 'libinput' }),
  feat({ id: 136, subsystem: 'hardware-driver', title: 'Hardware RNG Quality Monitor', complexity: 'low', interfaces: ['entropy'], moduleKey: 'undefined', collector: 'entropy' }),
  feat({ id: 137, subsystem: 'backup-recovery', title: 'restic Repository Health Checker', complexity: 'low', interfaces: ['restic'], moduleKey: 'undefined', collector: 'restic' }),
  feat({ id: 138, subsystem: 'backup-recovery', title: 'borgbackup Schedule Manager', complexity: 'medium', interfaces: ['borg'], moduleKey: 'undefined', collector: 'borg' }),
  feat({ id: 139, subsystem: 'backup-recovery', title: 'Backup Exclusion Rule Builder', complexity: 'medium', interfaces: ['rsync-dry-run'], moduleKey: 'undefined', collector: 'rsync-dry-run' }),
  feat({ id: 140, subsystem: 'backup-recovery', title: 'Recovery Boot Entry Creator', complexity: 'high', interfaces: ['grub-rescue'], moduleKey: 'undefined', collector: 'grub-rescue' }),
  feat({ id: 141, subsystem: 'backup-recovery', title: 'System Snapshot Differ', complexity: 'medium', interfaces: ['timeshift'], moduleKey: 'undefined', collector: 'timeshift' }),
  feat({ id: 142, subsystem: 'backup-recovery', title: 'Essential File Manifest Generator', complexity: 'medium', interfaces: ['etc-manifest'], moduleKey: 'undefined', collector: 'etc-manifest' }),
  feat({ id: 143, subsystem: 'backup-recovery', title: 'Live System Rescue Media Validator', complexity: 'medium', interfaces: ['isoinfo'], moduleKey: 'undefined', collector: 'isoinfo' }),
  feat({ id: 144, subsystem: 'backup-recovery', title: 'Incremental Backup Bandwidth Estimator', complexity: 'low', interfaces: ['find-newer'], moduleKey: 'undefined', collector: 'find-newer' }),
  feat({ id: 145, subsystem: 'developer-toolchain', title: 'Compiler Cache Dashboard', complexity: 'low', interfaces: ['ccache'], moduleKey: 'undefined', collector: 'ccache' }),
  feat({ id: 146, subsystem: 'developer-toolchain', title: 'Build System Detector & Advisor', complexity: 'low', interfaces: ['build-files'], moduleKey: 'undefined', collector: 'build-files' }),
  feat({ id: 147, subsystem: 'developer-toolchain', title: 'Library Dependency Resolver', complexity: 'medium', interfaces: ['ldd'], moduleKey: 'undefined', collector: 'ldd' }),
  feat({ id: 148, subsystem: 'developer-toolchain', title: 'Sanitizer Run Launcher', complexity: 'medium', interfaces: ['asan'], moduleKey: 'undefined', collector: 'asan' }),
  feat({ id: 149, subsystem: 'developer-toolchain', title: 'GDB / coredumpctl Debug Launcher', complexity: 'medium', interfaces: ['coredumpctl'], moduleKey: 'undefined', collector: 'coredumpctl' }),
  feat({ id: 150, subsystem: 'developer-toolchain', title: 'Valgrind Report Viewer', complexity: 'medium', interfaces: ['valgrind'], moduleKey: 'undefined', collector: 'valgrind' }),
  feat({ id: 151, subsystem: 'developer-toolchain', title: 'strace / ltrace Session Manager', complexity: 'medium', interfaces: ['strace'], moduleKey: 'undefined', collector: 'strace' }),
  feat({ id: 152, subsystem: 'developer-toolchain', title: 'Kernel Development Header Validator', complexity: 'low', interfaces: ['linux-headers'], moduleKey: 'undefined', collector: 'linux-headers' }),
  feat({ id: 153, subsystem: 'developer-toolchain', title: 'Cross-Compilation Environment Checker', complexity: 'low', interfaces: ['cross-gcc'], moduleKey: 'undefined', collector: 'cross-gcc' }),
  feat({ id: 154, subsystem: 'developer-toolchain', title: 'Performance Regression Test Framework', complexity: 'high', interfaces: ['benchmark-store'], moduleKey: 'undefined', collector: 'benchmark-store' }),
  feat({ id: 155, subsystem: 'developer-toolchain', title: 'Rust/Cargo Build Cache Inspector', complexity: 'low', interfaces: ['cargo-cache'], moduleKey: 'undefined', collector: 'cargo-cache' }),
  feat({ id: 156, subsystem: 'developer-toolchain', title: 'Python Virtual Environment Auditor', complexity: 'low', interfaces: ['venv'], moduleKey: 'undefined', collector: 'venv' }),
  feat({ id: 157, subsystem: 'developer-toolchain', title: 'Static Analysis Job Runner', complexity: 'medium', interfaces: ['clang-tidy'], moduleKey: 'undefined', collector: 'clang-tidy' }),
  feat({ id: 158, subsystem: 'developer-toolchain', title: 'Compilation Unit Hotspot Finder', complexity: 'medium', interfaces: ['make-timing'], moduleKey: 'undefined', collector: 'make-timing' }),
  feat({ id: 159, subsystem: 'qol-enhancements', title: 'Wizard Stepper Component', complexity: 'high', interfaces: ['wizard-stepper'], moduleKey: 'undefined', collector: 'wizard-stepper' }),
  feat({ id: 160, subsystem: 'qol-enhancements', title: 'Simulation/Dry-Run Mode', complexity: 'high', interfaces: ['dry-run'], moduleKey: 'undefined', collector: 'dry-run' }),
  feat({ id: 161, subsystem: 'qol-enhancements', title: 'Before/After Delta Display', complexity: 'high', interfaces: ['comparison'], moduleKey: 'undefined', collector: 'comparison' }),
  feat({ id: 162, subsystem: 'qol-enhancements', title: 'System-Wide Search', complexity: 'high', interfaces: ['search-index'], moduleKey: 'undefined', collector: 'search-index' }),
  feat({ id: 163, subsystem: 'qol-enhancements', title: 'Panel Pinning & Custom Dashboard', complexity: 'medium', interfaces: ['dashboard-pin'], moduleKey: 'undefined', collector: 'dashboard-pin' }),
  feat({ id: 164, subsystem: 'qol-enhancements', title: 'Keyboard Shortcut Layer', complexity: 'medium', interfaces: ['keybindings'], moduleKey: 'undefined', collector: 'keybindings' }),
  feat({ id: 165, subsystem: 'qol-enhancements', title: 'Distro Logo & Version Branding', complexity: 'low', interfaces: ['distro-branding'], moduleKey: 'undefined', collector: 'distro-branding' }),
  feat({ id: 166, subsystem: 'qol-enhancements', title: 'Clipboard-Friendly Values', complexity: 'medium', interfaces: ['clipboard'], moduleKey: 'undefined', collector: 'clipboard' }),
  feat({ id: 167, subsystem: 'qol-enhancements', title: 'Related Panel Suggestion Engine', complexity: 'high', interfaces: ['panel-suggest'], moduleKey: 'undefined', collector: 'panel-suggest' }),
  feat({ id: 168, subsystem: 'qol-enhancements', title: 'Threshold Preset Library', complexity: 'medium', interfaces: ['threshold-presets'], moduleKey: 'undefined', collector: 'threshold-presets' }),
  feat({ id: 169, subsystem: 'qol-enhancements', title: 'Journal Integration for Every Panel', complexity: 'medium', interfaces: ['journal-btn'], moduleKey: 'undefined', collector: 'journal-btn' }),
  feat({ id: 170, subsystem: 'qol-enhancements', title: 'Collapse Empty Sections', complexity: 'low', interfaces: ['collapse-empty'], moduleKey: 'undefined', collector: 'collapse-empty' }),
  feat({ id: 171, subsystem: 'qol-enhancements', title: 'Time Range Selector', complexity: 'medium', interfaces: ['time-range'], moduleKey: 'undefined', collector: 'time-range' }),
  feat({ id: 172, subsystem: 'qol-enhancements', title: 'Export as Ansible/Salt Task', complexity: 'high', interfaces: ['ansible-export'], moduleKey: 'undefined', collector: 'ansible-export' }),
  feat({ id: 173, subsystem: 'qol-enhancements', title: 'Codex Configuration Sync', complexity: 'high', interfaces: ['config-sync'], moduleKey: 'undefined', collector: 'config-sync' }),
  feat({ id: 174, subsystem: 'qol-enhancements', title: 'In-App Changelog', complexity: 'low', interfaces: ['changelog'], moduleKey: 'undefined', collector: 'changelog' }),
  feat({ id: 175, subsystem: 'emerging-forward', title: 'Landlock Sandbox Profile Designer', complexity: 'high', interfaces: ['landlock'], moduleKey: 'undefined', collector: 'landlock' }),
  feat({ id: 176, subsystem: 'emerging-forward', title: 'io_uring Fixed Buffer Manager', complexity: 'high', interfaces: ['io_uring'], moduleKey: 'undefined', collector: 'io_uring' }),
  feat({ id: 177, subsystem: 'emerging-forward', title: 'eBPF LSM Hook Inspector', complexity: 'medium', interfaces: ['bpf-lsm'], moduleKey: 'undefined', collector: 'bpf-lsm' }),
  feat({ id: 178, subsystem: 'emerging-forward', title: 'Rust-Native Kernel Module Builder', complexity: 'high', interfaces: ['rust-kernel'], moduleKey: 'undefined', collector: 'rust-kernel' }),
  feat({ id: 179, subsystem: 'emerging-forward', title: 'CPU Vulnerabilities & Mitigations Panel', complexity: 'low', interfaces: ['cpu-vuln'], moduleKey: 'undefined', collector: 'cpu-vuln' }),
  feat({ id: 180, subsystem: 'emerging-forward', title: 'Integrity Measurement Architecture Dashboard', complexity: 'medium', interfaces: ['ima'], moduleKey: 'undefined', collector: 'ima' }),
  feat({ id: 181, subsystem: 'emerging-forward', title: 'kdump Capture Configuration', complexity: 'high', interfaces: ['kdump'], moduleKey: 'undefined', collector: 'kdump' }),
  feat({ id: 182, subsystem: 'emerging-forward', title: 'Perf Event Paranoia Advisor', complexity: 'low', interfaces: ['perf-paranoid'], moduleKey: 'undefined', collector: 'perf-paranoid' }),
  feat({ id: 183, subsystem: 'emerging-forward', title: 'Kernel Lockdown Mode Inspector', complexity: 'low', interfaces: ['lockdown'], moduleKey: 'undefined', collector: 'lockdown' }),
  feat({ id: 184, subsystem: 'emerging-forward', title: 'RAID-Z / mdadm Rebuild Progress Monitor', complexity: 'medium', interfaces: ['mdadm'], moduleKey: 'undefined', collector: 'mdadm' }),
  feat({ id: 185, subsystem: 'emerging-forward', title: 'DRBD Health Panel', complexity: 'medium', interfaces: ['drbd'], moduleKey: 'undefined', collector: 'drbd' }),
  feat({ id: 186, subsystem: 'emerging-forward', title: 'OpenBMC / IPMI Remote Management Panel', complexity: 'medium', interfaces: ['ipmitool'], moduleKey: 'undefined', collector: 'ipmitool' }),
  feat({ id: 187, subsystem: 'emerging-forward', title: 'CPU Microcode Update Status', complexity: 'low', interfaces: ['microcode'], moduleKey: 'undefined', collector: 'microcode' }),
  feat({ id: 188, subsystem: 'emerging-forward', title: 'SGX Enclave Status Inspector', complexity: 'low', interfaces: ['sgx'], moduleKey: 'undefined', collector: 'sgx' }),
  feat({ id: 189, subsystem: 'emerging-forward', title: 'systemd-oomd Policy Editor', complexity: 'medium', interfaces: ['oomd'], moduleKey: 'undefined', collector: 'oomd' }),
  feat({ id: 190, subsystem: 'emerging-forward', title: 'Kernel Samepage Merging Governor', complexity: 'medium', interfaces: ['ksm'], moduleKey: 'undefined', collector: 'ksm' }),
  feat({ id: 191, subsystem: 'emerging-forward', title: 'VM Balloon / Virtio-mem Live Resize Panel', complexity: 'high', interfaces: ['virtio-mem'], moduleKey: 'undefined', collector: 'virtio-mem' }),
  feat({ id: 192, subsystem: 'emerging-forward', title: 'Transparent Hugepage Defrag Policy Advisor', complexity: 'medium', interfaces: ['thp'], moduleKey: 'undefined', collector: 'thp' }),
  feat({ id: 193, subsystem: 'emerging-forward', title: 'systemd-nspawn Container Builder', complexity: 'medium', interfaces: ['nspawn'], moduleKey: 'undefined', collector: 'nspawn' }),
  feat({ id: 194, subsystem: 'emerging-forward', title: 'Semantic Configuration Search', complexity: 'medium', interfaces: ['etc-search'], moduleKey: 'undefined', collector: 'etc-search' }),
  feat({ id: 195, subsystem: 'cross-subsystem-v3', title: 'Full Disk Encryption Posture Report', complexity: 'high', interfaces: ['encryption-posture'], moduleKey: 'undefined', collector: 'encryption-posture' }),
  feat({ id: 196, subsystem: 'cross-subsystem-v3', title: 'Container Workload Sizing Advisor', complexity: 'high', interfaces: ['container-sizing'], moduleKey: 'undefined', collector: 'container-sizing' }),
  feat({ id: 197, subsystem: 'cross-subsystem-v3', title: 'Network Security Posture Analyser', complexity: 'high', interfaces: ['network-security'], moduleKey: 'undefined', collector: 'network-security' }),
  feat({ id: 198, subsystem: 'cross-subsystem-v3', title: 'Power Budget Optimiser', complexity: 'high', interfaces: ['power-budget'], moduleKey: 'undefined', collector: 'power-budget' }),
  feat({ id: 199, subsystem: 'cross-subsystem-v3', title: 'Developer Environment Health Score', complexity: 'high', interfaces: ['dev-health'], moduleKey: 'undefined', collector: 'dev-health' }),
  feat({ id: 200, subsystem: 'cross-subsystem-v3', title: 'Memory Safety Risk Index', complexity: 'high', interfaces: ['memory-safety'], moduleKey: 'undefined', collector: 'memory-safety' }),
  feat({ id: 201, subsystem: 'cross-subsystem-v3', title: 'Workload Migration Readiness Checker', complexity: 'high', interfaces: ['migration-readiness'], moduleKey: 'undefined', collector: 'migration-readiness' }),
  feat({ id: 202, subsystem: 'cross-subsystem-v3', title: 'Incident Response Playbook Runner', complexity: 'high', interfaces: ['incident-playbook'], moduleKey: 'undefined', collector: 'incident-playbook' }),
  feat({ id: 203, subsystem: 'cross-subsystem-v3', title: 'Carbon/Energy Efficiency Score', complexity: 'high', interfaces: ['carbon-score'], moduleKey: 'undefined', collector: 'carbon-score' }),
  feat({ id: 204, subsystem: 'cross-subsystem-v3', title: 'Long-Term Trend Analyst', complexity: 'high', interfaces: ['trend-analyst'], moduleKey: 'undefined', collector: 'trend-analyst' }),
]);

export function getFeatureById(id: unknown) {
  const n = Number.parseInt(String(id ?? ''), 10);
  return LINUX_V3_FEATURES.find(f => f.id === n) ?? null;
}

export function listBySubsystem(subsystem: unknown) {
  const key = String(subsystem ?? '').trim();
  if (!key) return [...LINUX_V3_FEATURES];
  return LINUX_V3_FEATURES.filter(f => f.subsystem === key);
}

export function listByModule(moduleKey: unknown) {
  const key = String(moduleKey ?? '').trim();
  if (!key) return [...LINUX_V3_FEATURES];
  return LINUX_V3_FEATURES.filter(f => f.moduleKey === key);
}

export function countImplemented() {
  const total = LINUX_V3_FEATURES.length;
  const implemented = LINUX_V3_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };
