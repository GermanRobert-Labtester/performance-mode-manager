// Catalog of 110 Linux V4 diagnostics features (V4 brainstorm — zero overlap with V1/V2/V3).

const SUBSYSTEMS = Object.freeze([
  "landlock",
  "seccomp",
  "immutable-os",
  "ptp",
  "tls-lifecycle",
  "networkd",
  "storage-fabrics",
  "nic-offload",
  "lsm-stacking",
  "ebpf-platform",
  "app-behaviour"
] as const);

export type LinuxV4Subsystem = typeof SUBSYSTEMS[number];
export type LinuxV4FeatureComplexity = 'low' | 'medium' | 'high';
export interface LinuxV4FeatureMeta {
  readonly id: number;
  readonly subsystem: LinuxV4Subsystem;
  readonly title: string;
  readonly complexity: LinuxV4FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV4Subsystem;
  readonly collector: string;
}

type FeatArgs = {
  readonly id: number;
  readonly subsystem: LinuxV4Subsystem;
  readonly title: string;
  readonly complexity: LinuxV4FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV4Subsystem;
  readonly collector: string;
};

function feat({ id, subsystem, title, complexity, interfaces, moduleKey, collector }: FeatArgs): LinuxV4FeatureMeta {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110,
]));

export const LINUX_V4_FEATURES: readonly LinuxV4FeatureMeta[] = Object.freeze([
  feat({ id: 1, subsystem: "landlock", title: "Landlock ABI Version Detector", complexity: "low", interfaces: ["landlock_create_ruleset","LANDLOCK_ACCESS_*"], moduleKey: "landlock", collector: "abi-version" }),
  feat({ id: 2, subsystem: "landlock", title: "island Profile Browser", complexity: "low", interfaces: ["~/.config/island/","island TOML"], moduleKey: "landlock", collector: "island-browser" }),
  feat({ id: 3, subsystem: "landlock", title: "Landlock Policy Recorder", complexity: "high", interfaces: ["strace","fanotify","island TOML"], moduleKey: "landlock", collector: "policy-recorder" }),
  feat({ id: 4, subsystem: "landlock", title: "Landlock Violation Detector", complexity: "high", interfaces: ["bpftrace","LSM hooks"], moduleKey: "landlock", collector: "violation-detector" }),
  feat({ id: 5, subsystem: "landlock", title: "Network Restriction Validator", complexity: "medium", interfaces: ["LANDLOCK_ACCESS_NET_*"], moduleKey: "landlock", collector: "net-validator" }),
  feat({ id: 6, subsystem: "landlock", title: "Systemd Service Landlock Drop-in Generator", complexity: "medium", interfaces: ["systemctl edit","island"], moduleKey: "landlock", collector: "systemd-dropin" }),
  feat({ id: 7, subsystem: "landlock", title: "Landlock vs AppArmor Coverage Comparator", complexity: "low", interfaces: ["landlock","apparmor_parser"], moduleKey: "landlock", collector: "aa-compare" }),
  feat({ id: 8, subsystem: "landlock", title: "Process Sandbox Depth Score", complexity: "medium", interfaces: ["/proc/*/status","seccomp"], moduleKey: "landlock", collector: "sandbox-depth" }),
  feat({ id: 9, subsystem: "landlock", title: "Landlock Ruleset Size Estimator", complexity: "low", interfaces: ["getrlimit","RLIMIT_NOFILE"], moduleKey: "landlock", collector: "ruleset-size" }),
  feat({ id: 10, subsystem: "landlock", title: "Nested Sandbox Builder", complexity: "medium", interfaces: ["landlock_restrict_self"], moduleKey: "landlock", collector: "nested-sandbox" }),
  feat({ id: 11, subsystem: "landlock", title: "XDG Integration Sandbox", complexity: "medium", interfaces: ["$XDG_DATA_HOME","island TOML"], moduleKey: "landlock", collector: "xdg-sandbox" }),
  feat({ id: 12, subsystem: "landlock", title: "Landlock Context-Aware Policy Engine", complexity: "high", interfaces: ["island context"], moduleKey: "landlock", collector: "context-policy" }),
  feat({ id: 13, subsystem: "seccomp", title: "Syscall Profile Auto-Generator", complexity: "high", interfaces: ["bpftrace","libseccomp"], moduleKey: "seccomp", collector: "profile-gen" }),
  feat({ id: 14, subsystem: "seccomp", title: "OCI seccomp-bpf Hook Manager", complexity: "low", interfaces: ["podman inspect"], moduleKey: "seccomp", collector: "oci-hook" }),
  feat({ id: 15, subsystem: "seccomp", title: "Syscall Allowlist Diff Tool", complexity: "low", interfaces: ["seccomp JSON"], moduleKey: "seccomp", collector: "allowlist-diff" }),
  feat({ id: 16, subsystem: "seccomp", title: "seccomp Violation Log Viewer", complexity: "medium", interfaces: ["auditd","bpftrace"], moduleKey: "seccomp", collector: "violation-log" }),
  feat({ id: 17, subsystem: "seccomp", title: "seccomp Notify Mode Manager", complexity: "high", interfaces: ["SECCOMP_RET_USER_NOTIF"], moduleKey: "seccomp", collector: "notify-mode" }),
  feat({ id: 18, subsystem: "seccomp", title: "Syscall Risk Classifier", complexity: "medium", interfaces: ["libseccomp","risk taxonomy"], moduleKey: "seccomp", collector: "risk-class" }),
  feat({ id: 19, subsystem: "seccomp", title: "no_new_privs Enforcement Checker", complexity: "low", interfaces: ["/proc/*/status"], moduleKey: "seccomp", collector: "nnp-check" }),
  feat({ id: 20, subsystem: "seccomp", title: "Seccomp Profile Repository", complexity: "medium", interfaces: ["SystemCallFilter=","seccomp JSON"], moduleKey: "seccomp", collector: "profile-repo" }),
  feat({ id: 21, subsystem: "seccomp", title: "Argument-Level Syscall Filter Builder", complexity: "high", interfaces: ["libseccomp arg rules"], moduleKey: "seccomp", collector: "arg-filter" }),
  feat({ id: 22, subsystem: "seccomp", title: "Cross-Architecture Syscall Number Mapper", complexity: "medium", interfaces: ["syscall tables"], moduleKey: "seccomp", collector: "arch-map" }),
  feat({ id: 23, subsystem: "immutable-os", title: "Root Filesystem Mutability Auditor", complexity: "low", interfaces: ["findmnt","/proc/mounts"], moduleKey: "immutable-os", collector: "root-mutability" }),
  feat({ id: 24, subsystem: "immutable-os", title: "EROFS Image Builder", complexity: "medium", interfaces: ["mkfs.erofs"], moduleKey: "immutable-os", collector: "erofs-builder" }),
  feat({ id: 25, subsystem: "immutable-os", title: "composefs Integrity Verifier", complexity: "medium", interfaces: ["composefs-info","fsverity"], moduleKey: "immutable-os", collector: "composefs-verify" }),
  feat({ id: 26, subsystem: "immutable-os", title: "systemd-sysext Extension Manager", complexity: "low", interfaces: ["systemd-sysext"], moduleKey: "immutable-os", collector: "sysext" }),
  feat({ id: 27, subsystem: "immutable-os", title: "systemd-confext Configuration Extension Builder", complexity: "medium", interfaces: ["systemd-confext"], moduleKey: "immutable-os", collector: "confext" }),
  feat({ id: 28, subsystem: "immutable-os", title: "OverlayFS Writable Layer Inspector", complexity: "medium", interfaces: ["overlay upper"], moduleKey: "immutable-os", collector: "overlay-upper" }),
  feat({ id: 29, subsystem: "immutable-os", title: "Transient Root Mode Advisor", complexity: "low", interfaces: ["overlay","tmpfs"], moduleKey: "immutable-os", collector: "transient-root" }),
  feat({ id: 30, subsystem: "immutable-os", title: "fsverity File Signing Workflow", complexity: "medium", interfaces: ["fsverity-utils"], moduleKey: "immutable-os", collector: "fsverity" }),
  feat({ id: 31, subsystem: "immutable-os", title: "A/B Partition Update Status Panel", complexity: "medium", interfaces: ["bootctl","ostree"], moduleKey: "immutable-os", collector: "ab-slot" }),
  feat({ id: 32, subsystem: "immutable-os", title: "OSTree / rpm-ostree Update Inspector", complexity: "medium", interfaces: ["rpm-ostree","ostree"], moduleKey: "immutable-os", collector: "ostree" }),
  feat({ id: 33, subsystem: "ptp", title: "Hardware Timestamping Capability Checker", complexity: "low", interfaces: ["ethtool -T"], moduleKey: "ptp", collector: "hw-timestamp" }),
  feat({ id: 34, subsystem: "ptp", title: "ptp4l Slave Offset Live Graph", complexity: "medium", interfaces: ["journalctl ptp4l","pmc"], moduleKey: "ptp", collector: "slave-offset" }),
  feat({ id: 35, subsystem: "ptp", title: "PTP Grandmaster Selection Explainer", complexity: "medium", interfaces: ["pmc CURRENT_DATA_SET"], moduleKey: "ptp", collector: "grandmaster" }),
  feat({ id: 36, subsystem: "ptp", title: "phc2sys System Clock Offset Monitor", complexity: "medium", interfaces: ["phc2sys","CLOCK_TAI"], moduleKey: "ptp", collector: "phc2sys" }),
  feat({ id: 37, subsystem: "ptp", title: "NTP/PTP Hybrid Mode Configurator", complexity: "high", interfaces: ["chrony PHC","ptp4l"], moduleKey: "ptp", collector: "hybrid" }),
  feat({ id: 38, subsystem: "ptp", title: "PTP Port State Monitor", complexity: "low", interfaces: ["pmc PORT_DATA_SET"], moduleKey: "ptp", collector: "port-state" }),
  feat({ id: 39, subsystem: "ptp", title: "PHC Clock Device Manager", complexity: "low", interfaces: ["/dev/ptp*","phc_ctl"], moduleKey: "ptp", collector: "phc-devices" }),
  feat({ id: 40, subsystem: "ptp", title: "Transparent Clock Mode Advisor", complexity: "medium", interfaces: ["ptp4l.conf"], moduleKey: "ptp", collector: "tc-mode" }),
  feat({ id: 41, subsystem: "ptp", title: "PTP Network Path Latency Analyser", complexity: "medium", interfaces: ["pmc delay"], moduleKey: "ptp", collector: "path-latency" }),
  feat({ id: 42, subsystem: "ptp", title: "PTP Firewall Rule Validator", complexity: "low", interfaces: ["nft","UDP 319/320"], moduleKey: "ptp", collector: "firewall" }),
  feat({ id: 43, subsystem: "tls-lifecycle", title: "System-Wide Certificate Inventory", complexity: "medium", interfaces: ["openssl","/etc/ssl"], moduleKey: "tls-lifecycle", collector: "cert-inventory" }),
  feat({ id: 44, subsystem: "tls-lifecycle", title: "Expiry Countdown & Alert Engine", complexity: "medium", interfaces: ["cert inventory"], moduleKey: "tls-lifecycle", collector: "expiry-alerts" }),
  feat({ id: 45, subsystem: "tls-lifecycle", title: "Certbot Domain & Renewal Status Panel", complexity: "low", interfaces: ["certbot"], moduleKey: "tls-lifecycle", collector: "certbot" }),
  feat({ id: 46, subsystem: "tls-lifecycle", title: "ACME Account Manager", complexity: "medium", interfaces: ["certbot","acme.sh"], moduleKey: "tls-lifecycle", collector: "acme-accounts" }),
  feat({ id: 47, subsystem: "tls-lifecycle", title: "Certificate Chain Validator", complexity: "low", interfaces: ["openssl verify"], moduleKey: "tls-lifecycle", collector: "chain-validate" }),
  feat({ id: 48, subsystem: "tls-lifecycle", title: "Private Key Exposure Auditor", complexity: "low", interfaces: ["*.key","stat"], moduleKey: "tls-lifecycle", collector: "key-exposure" }),
  feat({ id: 49, subsystem: "tls-lifecycle", title: "Certificate Transparency Log Monitor", complexity: "medium", interfaces: ["crt.sh"], moduleKey: "tls-lifecycle", collector: "ct-monitor" }),
  feat({ id: 50, subsystem: "tls-lifecycle", title: "TLS Protocol & Cipher Auditor", complexity: "medium", interfaces: ["testssl.sh","openssl"], moduleKey: "tls-lifecycle", collector: "cipher-audit" }),
  feat({ id: 51, subsystem: "tls-lifecycle", title: "Certificate Pinning & HPKP Inspector", complexity: "medium", interfaces: ["HSTS","TLSA"], moduleKey: "tls-lifecycle", collector: "pinning" }),
  feat({ id: 52, subsystem: "tls-lifecycle", title: "Automated Renewal Hook Tester", complexity: "medium", interfaces: ["certbot dry-run"], moduleKey: "tls-lifecycle", collector: "renewal-hooks" }),
  feat({ id: 53, subsystem: "networkd", title: "networkd Configuration Topology Map", complexity: "medium", interfaces: [".netdev",".network"], moduleKey: "networkd", collector: "topology-map" }),
  feat({ id: 54, subsystem: "networkd", title: "Bond Health Monitor", complexity: "low", interfaces: ["/proc/net/bonding"], moduleKey: "networkd", collector: "bond-health" }),
  feat({ id: 55, subsystem: "networkd", title: "LACP 802.3ad Negotiation Inspector", complexity: "medium", interfaces: ["bonding LACP"], moduleKey: "networkd", collector: "lacp" }),
  feat({ id: 56, subsystem: "networkd", title: "VLAN Configuration Wizard", complexity: "low", interfaces: ["Kind=vlan"], moduleKey: "networkd", collector: "vlan-wizard" }),
  feat({ id: 57, subsystem: "networkd", title: "Bridge STP Status Panel", complexity: "medium", interfaces: ["bridge","STP"], moduleKey: "networkd", collector: "bridge-stp" }),
  feat({ id: 58, subsystem: "networkd", title: "macvlan / ipvlan Mode Explainer & Creator", complexity: "medium", interfaces: ["macvlan","ipvlan"], moduleKey: "networkd", collector: "macvlan" }),
  feat({ id: 59, subsystem: "networkd", title: "networkd Online State Tracker", complexity: "low", interfaces: ["networkctl"], moduleKey: "networkd", collector: "online-state" }),
  feat({ id: 60, subsystem: "networkd", title: "WireGuard Peer Topology Visualiser", complexity: "medium", interfaces: ["wg show"], moduleKey: "networkd", collector: "wg-topology" }),
  feat({ id: 61, subsystem: "networkd", title: "Predictable Network Naming Audit", complexity: "medium", interfaces: ["udev","eth0"], moduleKey: "networkd", collector: "naming-audit" }),
  feat({ id: 62, subsystem: "networkd", title: "networkd Drop-in Override Manager", complexity: "medium", interfaces: [".network.d"], moduleKey: "networkd", collector: "dropin-mgr" }),
  feat({ id: 63, subsystem: "networkd", title: "Multi-Homing & Source Routing Configurator", complexity: "high", interfaces: ["ip rule","RoutingPolicyRule"], moduleKey: "networkd", collector: "multi-home" }),
  feat({ id: 64, subsystem: "networkd", title: "SR-IOV Virtual Function Activator", complexity: "high", interfaces: ["sriov_numvfs"], moduleKey: "networkd", collector: "sriov" }),
  feat({ id: 65, subsystem: "storage-fabrics", title: "NVMe-oF Target Discoverer", complexity: "medium", interfaces: ["nvme discover"], moduleKey: "storage-fabrics", collector: "nvmeof-discover" }),
  feat({ id: 66, subsystem: "storage-fabrics", title: "DM-Multipath Topology Viewer", complexity: "medium", interfaces: ["multipath -ll"], moduleKey: "storage-fabrics", collector: "mpath-topo" }),
  feat({ id: 67, subsystem: "storage-fabrics", title: "Multipath Path Failover Simulator", complexity: "high", interfaces: ["multipathd"], moduleKey: "storage-fabrics", collector: "mpath-failover" }),
  feat({ id: 68, subsystem: "storage-fabrics", title: "iSCSI Session Health Monitor", complexity: "low", interfaces: ["iscsiadm"], moduleKey: "storage-fabrics", collector: "iscsi-session" }),
  feat({ id: 69, subsystem: "storage-fabrics", title: "multipath.conf Generator Wizard", complexity: "medium", interfaces: ["multipath.conf"], moduleKey: "storage-fabrics", collector: "mpath-conf" }),
  feat({ id: 70, subsystem: "storage-fabrics", title: "NVMe Namespace & Controller Inspector", complexity: "low", interfaces: ["nvme list"], moduleKey: "storage-fabrics", collector: "nvme-ns" }),
  feat({ id: 71, subsystem: "storage-fabrics", title: "io_uring NVMe Passthrough Readiness Check", complexity: "medium", interfaces: ["IORING_OP_URING_CMD"], moduleKey: "storage-fabrics", collector: "iouring-nvme" }),
  feat({ id: 72, subsystem: "storage-fabrics", title: "Storage Path Load Balance Optimiser", complexity: "medium", interfaces: ["path_selector"], moduleKey: "storage-fabrics", collector: "load-balance" }),
  feat({ id: 73, subsystem: "storage-fabrics", title: "iSCSI Initiator Name Manager", complexity: "low", interfaces: ["initiatorname.iscsi"], moduleKey: "storage-fabrics", collector: "iqn" }),
  feat({ id: 74, subsystem: "storage-fabrics", title: "LIO Target Configuration Inspector", complexity: "medium", interfaces: ["targetcli"], moduleKey: "storage-fabrics", collector: "lio-target" }),
  feat({ id: 75, subsystem: "nic-offload", title: "Offload Feature Audit Panel", complexity: "low", interfaces: ["ethtool -k"], moduleKey: "nic-offload", collector: "offload-audit" }),
  feat({ id: 76, subsystem: "nic-offload", title: "TSO/GSO Tunnel Compatibility Checker", complexity: "medium", interfaces: ["ethtool -k","tunnels"], moduleKey: "nic-offload", collector: "tso-tunnel" }),
  feat({ id: 77, subsystem: "nic-offload", title: "GRO Coalescing Interval Tuner", complexity: "low", interfaces: ["gro_flush_timeout"], moduleKey: "nic-offload", collector: "gro-tuner" }),
  feat({ id: 78, subsystem: "nic-offload", title: "Large Receive Offload (LRO) vs GRO Decision Guide", complexity: "low", interfaces: ["LRO","GRO"], moduleKey: "nic-offload", collector: "lro-gro" }),
  feat({ id: 79, subsystem: "nic-offload", title: "RSS Queue Configuration", complexity: "medium", interfaces: ["ethtool -l","rps_cpus"], moduleKey: "nic-offload", collector: "rss" }),
  feat({ id: 80, subsystem: "nic-offload", title: "RDMA / RoCE Capability Detector", complexity: "medium", interfaces: ["rdma","ibv_devinfo"], moduleKey: "nic-offload", collector: "rdma" }),
  feat({ id: 81, subsystem: "nic-offload", title: "NIC Firmware Version & Update Checker", complexity: "low", interfaces: ["ethtool -i"], moduleKey: "nic-offload", collector: "nic-fw" }),
  feat({ id: 82, subsystem: "nic-offload", title: "Adaptive Interrupt Coalescing Tuner", complexity: "medium", interfaces: ["ethtool -c"], moduleKey: "nic-offload", collector: "irq-coalesce" }),
  feat({ id: 83, subsystem: "lsm-stacking", title: "Active LSM Stack Inspector", complexity: "low", interfaces: ["/sys/kernel/security/lsm"], moduleKey: "lsm-stacking", collector: "lsm-stack" }),
  feat({ id: 84, subsystem: "lsm-stacking", title: "Yama ptrace Scope Controller", complexity: "low", interfaces: ["yama.ptrace_scope"], moduleKey: "lsm-stacking", collector: "yama" }),
  feat({ id: 85, subsystem: "lsm-stacking", title: "LSM Denial Cross-Correlator", complexity: "medium", interfaces: ["audit","aa-status"], moduleKey: "lsm-stacking", collector: "denial-xcorr" }),
  feat({ id: 86, subsystem: "lsm-stacking", title: "IMA/EVM Policy Builder", complexity: "high", interfaces: ["ima_policy"], moduleKey: "lsm-stacking", collector: "ima-evm" }),
  feat({ id: 87, subsystem: "lsm-stacking", title: "Kernel Lockdown Capability Matrix", complexity: "low", interfaces: ["lockdown"], moduleKey: "lsm-stacking", collector: "lockdown" }),
  feat({ id: 88, subsystem: "lsm-stacking", title: "SELinux Boolean Dependency Map", complexity: "medium", interfaces: ["semanage boolean"], moduleKey: "lsm-stacking", collector: "selinux-bool" }),
  feat({ id: 89, subsystem: "lsm-stacking", title: "AppArmor Profile Generation Assistant", complexity: "high", interfaces: ["aa-genprof"], moduleKey: "lsm-stacking", collector: "aa-genprof" }),
  feat({ id: 90, subsystem: "lsm-stacking", title: "Security Capability Inventory", complexity: "medium", interfaces: ["CapEff","getpcaps"], moduleKey: "lsm-stacking", collector: "cap-inventory" }),
  feat({ id: 91, subsystem: "ebpf-platform", title: "BPF CO-RE Portability Checker", complexity: "medium", interfaces: ["bpftool","BTF"], moduleKey: "ebpf-platform", collector: "core-check" }),
  feat({ id: 92, subsystem: "ebpf-platform", title: "BTF Browser", complexity: "medium", interfaces: ["bpftool btf","vmlinux BTF"], moduleKey: "ebpf-platform", collector: "btf-browser" }),
  feat({ id: 93, subsystem: "ebpf-platform", title: "eBPF Ring Buffer Monitor", complexity: "medium", interfaces: ["bpftool map ringbuf"], moduleKey: "ebpf-platform", collector: "ringbuf" }),
  feat({ id: 94, subsystem: "ebpf-platform", title: "Cilium / eBPF Service Mesh Health Panel", complexity: "high", interfaces: ["cilium"], moduleKey: "ebpf-platform", collector: "cilium" }),
  feat({ id: 95, subsystem: "ebpf-platform", title: "BPF Verifier Complexity Budget Inspector", complexity: "medium", interfaces: ["bpftool prog"], moduleKey: "ebpf-platform", collector: "verifier-budget" }),
  feat({ id: 96, subsystem: "ebpf-platform", title: "eBPF Iterators Demo Panel", complexity: "high", interfaces: ["BPF_PROG_TYPE_ITER"], moduleKey: "ebpf-platform", collector: "iterators" }),
  feat({ id: 97, subsystem: "ebpf-platform", title: "Network Policy Enforcement Map", complexity: "high", interfaces: ["cilium policy"], moduleKey: "ebpf-platform", collector: "net-policy" }),
  feat({ id: 98, subsystem: "ebpf-platform", title: "Kernel Struct Layout Change Detector", complexity: "high", interfaces: ["BTF diff"], moduleKey: "ebpf-platform", collector: "struct-layout" }),
  feat({ id: 99, subsystem: "ebpf-platform", title: "eBPF Prog Load Time Profiler", complexity: "medium", interfaces: ["bpf_prog_load"], moduleKey: "ebpf-platform", collector: "load-time" }),
  feat({ id: 100, subsystem: "ebpf-platform", title: "cBPF to eBPF Migration Advisor", complexity: "low", interfaces: ["SO_ATTACH_FILTER"], moduleKey: "ebpf-platform", collector: "cbpf-migrate" }),
  feat({ id: 101, subsystem: "app-behaviour", title: "Application Fingerprint Builder", complexity: "high", interfaces: ["strace","bpftrace"], moduleKey: "app-behaviour", collector: "fingerprint" }),
  feat({ id: 102, subsystem: "app-behaviour", title: "Filesystem Access Heatmap", complexity: "medium", interfaces: ["fanotify"], moduleKey: "app-behaviour", collector: "fs-heatmap" }),
  feat({ id: 103, subsystem: "app-behaviour", title: "Network Destination Map", complexity: "medium", interfaces: ["ss -tp"], moduleKey: "app-behaviour", collector: "net-dest" }),
  feat({ id: 104, subsystem: "app-behaviour", title: "Memory Allocation Pattern Analyser", complexity: "medium", interfaces: ["/proc/*/smaps"], moduleKey: "app-behaviour", collector: "mem-pattern" }),
  feat({ id: 105, subsystem: "app-behaviour", title: "Library Call Frequency Analyser", complexity: "medium", interfaces: ["ltrace"], moduleKey: "app-behaviour", collector: "ltrace" }),
  feat({ id: 106, subsystem: "app-behaviour", title: "CPU Branch Mispredict Tracker", complexity: "medium", interfaces: ["perf branch-misses"], moduleKey: "app-behaviour", collector: "branch-misp" }),
  feat({ id: 107, subsystem: "app-behaviour", title: "Application CPU Affinity Profiler", complexity: "medium", interfaces: ["/proc/*/stat"], moduleKey: "app-behaviour", collector: "affinity" }),
  feat({ id: 108, subsystem: "app-behaviour", title: "IPC Rate Analyser", complexity: "low", interfaces: ["perf instructions,cycles"], moduleKey: "app-behaviour", collector: "ipc-rate" }),
  feat({ id: 109, subsystem: "app-behaviour", title: "Application Latency Histogram", complexity: "high", interfaces: ["perf probe"], moduleKey: "app-behaviour", collector: "latency-hist" }),
  feat({ id: 110, subsystem: "app-behaviour", title: "Startup Time Decomposer", complexity: "medium", interfaces: ["LD_DEBUG","strace"], moduleKey: "app-behaviour", collector: "startup" }),
]);

export function getFeatureById(id: unknown) {
  return LINUX_V4_FEATURES.find(f => f.id === Number(id)) ?? null;
}

export function listBySubsystem(subsystem: unknown) {
  return LINUX_V4_FEATURES.filter(f => f.subsystem === subsystem);
}

export function countImplemented() {
  const total = LINUX_V4_FEATURES.length;
  const implemented = LINUX_V4_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };
export default LINUX_V4_FEATURES;
