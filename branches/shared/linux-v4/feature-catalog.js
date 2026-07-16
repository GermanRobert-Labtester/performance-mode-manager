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
]);

function feat(id, subsystem, title, complexity, interfaces, moduleKey, collector) {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110,
]));

export const LINUX_V4_FEATURES = Object.freeze([
  feat(1, "landlock", "Landlock ABI Version Detector", "low", ["landlock_create_ruleset","LANDLOCK_ACCESS_*"], "landlock", "abi-version"),
  feat(2, "landlock", "island Profile Browser", "low", ["~/.config/island/","island TOML"], "landlock", "island-browser"),
  feat(3, "landlock", "Landlock Policy Recorder", "high", ["strace","fanotify","island TOML"], "landlock", "policy-recorder"),
  feat(4, "landlock", "Landlock Violation Detector", "high", ["bpftrace","LSM hooks"], "landlock", "violation-detector"),
  feat(5, "landlock", "Network Restriction Validator", "medium", ["LANDLOCK_ACCESS_NET_*"], "landlock", "net-validator"),
  feat(6, "landlock", "Systemd Service Landlock Drop-in Generator", "medium", ["systemctl edit","island"], "landlock", "systemd-dropin"),
  feat(7, "landlock", "Landlock vs AppArmor Coverage Comparator", "low", ["landlock","apparmor_parser"], "landlock", "aa-compare"),
  feat(8, "landlock", "Process Sandbox Depth Score", "medium", ["/proc/*/status","seccomp"], "landlock", "sandbox-depth"),
  feat(9, "landlock", "Landlock Ruleset Size Estimator", "low", ["getrlimit","RLIMIT_NOFILE"], "landlock", "ruleset-size"),
  feat(10, "landlock", "Nested Sandbox Builder", "medium", ["landlock_restrict_self"], "landlock", "nested-sandbox"),
  feat(11, "landlock", "XDG Integration Sandbox", "medium", ["$XDG_DATA_HOME","island TOML"], "landlock", "xdg-sandbox"),
  feat(12, "landlock", "Landlock Context-Aware Policy Engine", "high", ["island context"], "landlock", "context-policy"),
  feat(13, "seccomp", "Syscall Profile Auto-Generator", "high", ["bpftrace","libseccomp"], "seccomp", "profile-gen"),
  feat(14, "seccomp", "OCI seccomp-bpf Hook Manager", "low", ["podman inspect"], "seccomp", "oci-hook"),
  feat(15, "seccomp", "Syscall Allowlist Diff Tool", "low", ["seccomp JSON"], "seccomp", "allowlist-diff"),
  feat(16, "seccomp", "seccomp Violation Log Viewer", "medium", ["auditd","bpftrace"], "seccomp", "violation-log"),
  feat(17, "seccomp", "seccomp Notify Mode Manager", "high", ["SECCOMP_RET_USER_NOTIF"], "seccomp", "notify-mode"),
  feat(18, "seccomp", "Syscall Risk Classifier", "medium", ["libseccomp","risk taxonomy"], "seccomp", "risk-class"),
  feat(19, "seccomp", "no_new_privs Enforcement Checker", "low", ["/proc/*/status"], "seccomp", "nnp-check"),
  feat(20, "seccomp", "Seccomp Profile Repository", "medium", ["SystemCallFilter=","seccomp JSON"], "seccomp", "profile-repo"),
  feat(21, "seccomp", "Argument-Level Syscall Filter Builder", "high", ["libseccomp arg rules"], "seccomp", "arg-filter"),
  feat(22, "seccomp", "Cross-Architecture Syscall Number Mapper", "medium", ["syscall tables"], "seccomp", "arch-map"),
  feat(23, "immutable-os", "Root Filesystem Mutability Auditor", "low", ["findmnt","/proc/mounts"], "immutable-os", "root-mutability"),
  feat(24, "immutable-os", "EROFS Image Builder", "medium", ["mkfs.erofs"], "immutable-os", "erofs-builder"),
  feat(25, "immutable-os", "composefs Integrity Verifier", "medium", ["composefs-info","fsverity"], "immutable-os", "composefs-verify"),
  feat(26, "immutable-os", "systemd-sysext Extension Manager", "low", ["systemd-sysext"], "immutable-os", "sysext"),
  feat(27, "immutable-os", "systemd-confext Configuration Extension Builder", "medium", ["systemd-confext"], "immutable-os", "confext"),
  feat(28, "immutable-os", "OverlayFS Writable Layer Inspector", "medium", ["overlay upper"], "immutable-os", "overlay-upper"),
  feat(29, "immutable-os", "Transient Root Mode Advisor", "low", ["overlay","tmpfs"], "immutable-os", "transient-root"),
  feat(30, "immutable-os", "fsverity File Signing Workflow", "medium", ["fsverity-utils"], "immutable-os", "fsverity"),
  feat(31, "immutable-os", "A/B Partition Update Status Panel", "medium", ["bootctl","ostree"], "immutable-os", "ab-slot"),
  feat(32, "immutable-os", "OSTree / rpm-ostree Update Inspector", "medium", ["rpm-ostree","ostree"], "immutable-os", "ostree"),
  feat(33, "ptp", "Hardware Timestamping Capability Checker", "low", ["ethtool -T"], "ptp", "hw-timestamp"),
  feat(34, "ptp", "ptp4l Slave Offset Live Graph", "medium", ["journalctl ptp4l","pmc"], "ptp", "slave-offset"),
  feat(35, "ptp", "PTP Grandmaster Selection Explainer", "medium", ["pmc CURRENT_DATA_SET"], "ptp", "grandmaster"),
  feat(36, "ptp", "phc2sys System Clock Offset Monitor", "medium", ["phc2sys","CLOCK_TAI"], "ptp", "phc2sys"),
  feat(37, "ptp", "NTP/PTP Hybrid Mode Configurator", "high", ["chrony PHC","ptp4l"], "ptp", "hybrid"),
  feat(38, "ptp", "PTP Port State Monitor", "low", ["pmc PORT_DATA_SET"], "ptp", "port-state"),
  feat(39, "ptp", "PHC Clock Device Manager", "low", ["/dev/ptp*","phc_ctl"], "ptp", "phc-devices"),
  feat(40, "ptp", "Transparent Clock Mode Advisor", "medium", ["ptp4l.conf"], "ptp", "tc-mode"),
  feat(41, "ptp", "PTP Network Path Latency Analyser", "medium", ["pmc delay"], "ptp", "path-latency"),
  feat(42, "ptp", "PTP Firewall Rule Validator", "low", ["nft","UDP 319/320"], "ptp", "firewall"),
  feat(43, "tls-lifecycle", "System-Wide Certificate Inventory", "medium", ["openssl","/etc/ssl"], "tls-lifecycle", "cert-inventory"),
  feat(44, "tls-lifecycle", "Expiry Countdown & Alert Engine", "medium", ["cert inventory"], "tls-lifecycle", "expiry-alerts"),
  feat(45, "tls-lifecycle", "Certbot Domain & Renewal Status Panel", "low", ["certbot"], "tls-lifecycle", "certbot"),
  feat(46, "tls-lifecycle", "ACME Account Manager", "medium", ["certbot","acme.sh"], "tls-lifecycle", "acme-accounts"),
  feat(47, "tls-lifecycle", "Certificate Chain Validator", "low", ["openssl verify"], "tls-lifecycle", "chain-validate"),
  feat(48, "tls-lifecycle", "Private Key Exposure Auditor", "low", ["*.key","stat"], "tls-lifecycle", "key-exposure"),
  feat(49, "tls-lifecycle", "Certificate Transparency Log Monitor", "medium", ["crt.sh"], "tls-lifecycle", "ct-monitor"),
  feat(50, "tls-lifecycle", "TLS Protocol & Cipher Auditor", "medium", ["testssl.sh","openssl"], "tls-lifecycle", "cipher-audit"),
  feat(51, "tls-lifecycle", "Certificate Pinning & HPKP Inspector", "medium", ["HSTS","TLSA"], "tls-lifecycle", "pinning"),
  feat(52, "tls-lifecycle", "Automated Renewal Hook Tester", "medium", ["certbot dry-run"], "tls-lifecycle", "renewal-hooks"),
  feat(53, "networkd", "networkd Configuration Topology Map", "medium", [".netdev",".network"], "networkd", "topology-map"),
  feat(54, "networkd", "Bond Health Monitor", "low", ["/proc/net/bonding"], "networkd", "bond-health"),
  feat(55, "networkd", "LACP 802.3ad Negotiation Inspector", "medium", ["bonding LACP"], "networkd", "lacp"),
  feat(56, "networkd", "VLAN Configuration Wizard", "low", ["Kind=vlan"], "networkd", "vlan-wizard"),
  feat(57, "networkd", "Bridge STP Status Panel", "medium", ["bridge","STP"], "networkd", "bridge-stp"),
  feat(58, "networkd", "macvlan / ipvlan Mode Explainer & Creator", "medium", ["macvlan","ipvlan"], "networkd", "macvlan"),
  feat(59, "networkd", "networkd Online State Tracker", "low", ["networkctl"], "networkd", "online-state"),
  feat(60, "networkd", "WireGuard Peer Topology Visualiser", "medium", ["wg show"], "networkd", "wg-topology"),
  feat(61, "networkd", "Predictable Network Naming Audit", "medium", ["udev","eth0"], "networkd", "naming-audit"),
  feat(62, "networkd", "networkd Drop-in Override Manager", "medium", [".network.d"], "networkd", "dropin-mgr"),
  feat(63, "networkd", "Multi-Homing & Source Routing Configurator", "high", ["ip rule","RoutingPolicyRule"], "networkd", "multi-home"),
  feat(64, "networkd", "SR-IOV Virtual Function Activator", "high", ["sriov_numvfs"], "networkd", "sriov"),
  feat(65, "storage-fabrics", "NVMe-oF Target Discoverer", "medium", ["nvme discover"], "storage-fabrics", "nvmeof-discover"),
  feat(66, "storage-fabrics", "DM-Multipath Topology Viewer", "medium", ["multipath -ll"], "storage-fabrics", "mpath-topo"),
  feat(67, "storage-fabrics", "Multipath Path Failover Simulator", "high", ["multipathd"], "storage-fabrics", "mpath-failover"),
  feat(68, "storage-fabrics", "iSCSI Session Health Monitor", "low", ["iscsiadm"], "storage-fabrics", "iscsi-session"),
  feat(69, "storage-fabrics", "multipath.conf Generator Wizard", "medium", ["multipath.conf"], "storage-fabrics", "mpath-conf"),
  feat(70, "storage-fabrics", "NVMe Namespace & Controller Inspector", "low", ["nvme list"], "storage-fabrics", "nvme-ns"),
  feat(71, "storage-fabrics", "io_uring NVMe Passthrough Readiness Check", "medium", ["IORING_OP_URING_CMD"], "storage-fabrics", "iouring-nvme"),
  feat(72, "storage-fabrics", "Storage Path Load Balance Optimiser", "medium", ["path_selector"], "storage-fabrics", "load-balance"),
  feat(73, "storage-fabrics", "iSCSI Initiator Name Manager", "low", ["initiatorname.iscsi"], "storage-fabrics", "iqn"),
  feat(74, "storage-fabrics", "LIO Target Configuration Inspector", "medium", ["targetcli"], "storage-fabrics", "lio-target"),
  feat(75, "nic-offload", "Offload Feature Audit Panel", "low", ["ethtool -k"], "nic-offload", "offload-audit"),
  feat(76, "nic-offload", "TSO/GSO Tunnel Compatibility Checker", "medium", ["ethtool -k","tunnels"], "nic-offload", "tso-tunnel"),
  feat(77, "nic-offload", "GRO Coalescing Interval Tuner", "low", ["gro_flush_timeout"], "nic-offload", "gro-tuner"),
  feat(78, "nic-offload", "Large Receive Offload (LRO) vs GRO Decision Guide", "low", ["LRO","GRO"], "nic-offload", "lro-gro"),
  feat(79, "nic-offload", "RSS Queue Configuration", "medium", ["ethtool -l","rps_cpus"], "nic-offload", "rss"),
  feat(80, "nic-offload", "RDMA / RoCE Capability Detector", "medium", ["rdma","ibv_devinfo"], "nic-offload", "rdma"),
  feat(81, "nic-offload", "NIC Firmware Version & Update Checker", "low", ["ethtool -i"], "nic-offload", "nic-fw"),
  feat(82, "nic-offload", "Adaptive Interrupt Coalescing Tuner", "medium", ["ethtool -c"], "nic-offload", "irq-coalesce"),
  feat(83, "lsm-stacking", "Active LSM Stack Inspector", "low", ["/sys/kernel/security/lsm"], "lsm-stacking", "lsm-stack"),
  feat(84, "lsm-stacking", "Yama ptrace Scope Controller", "low", ["yama.ptrace_scope"], "lsm-stacking", "yama"),
  feat(85, "lsm-stacking", "LSM Denial Cross-Correlator", "medium", ["audit","aa-status"], "lsm-stacking", "denial-xcorr"),
  feat(86, "lsm-stacking", "IMA/EVM Policy Builder", "high", ["ima_policy"], "lsm-stacking", "ima-evm"),
  feat(87, "lsm-stacking", "Kernel Lockdown Capability Matrix", "low", ["lockdown"], "lsm-stacking", "lockdown"),
  feat(88, "lsm-stacking", "SELinux Boolean Dependency Map", "medium", ["semanage boolean"], "lsm-stacking", "selinux-bool"),
  feat(89, "lsm-stacking", "AppArmor Profile Generation Assistant", "high", ["aa-genprof"], "lsm-stacking", "aa-genprof"),
  feat(90, "lsm-stacking", "Security Capability Inventory", "medium", ["CapEff","getpcaps"], "lsm-stacking", "cap-inventory"),
  feat(91, "ebpf-platform", "BPF CO-RE Portability Checker", "medium", ["bpftool","BTF"], "ebpf-platform", "core-check"),
  feat(92, "ebpf-platform", "BTF Browser", "medium", ["bpftool btf","vmlinux BTF"], "ebpf-platform", "btf-browser"),
  feat(93, "ebpf-platform", "eBPF Ring Buffer Monitor", "medium", ["bpftool map ringbuf"], "ebpf-platform", "ringbuf"),
  feat(94, "ebpf-platform", "Cilium / eBPF Service Mesh Health Panel", "high", ["cilium"], "ebpf-platform", "cilium"),
  feat(95, "ebpf-platform", "BPF Verifier Complexity Budget Inspector", "medium", ["bpftool prog"], "ebpf-platform", "verifier-budget"),
  feat(96, "ebpf-platform", "eBPF Iterators Demo Panel", "high", ["BPF_PROG_TYPE_ITER"], "ebpf-platform", "iterators"),
  feat(97, "ebpf-platform", "Network Policy Enforcement Map", "high", ["cilium policy"], "ebpf-platform", "net-policy"),
  feat(98, "ebpf-platform", "Kernel Struct Layout Change Detector", "high", ["BTF diff"], "ebpf-platform", "struct-layout"),
  feat(99, "ebpf-platform", "eBPF Prog Load Time Profiler", "medium", ["bpf_prog_load"], "ebpf-platform", "load-time"),
  feat(100, "ebpf-platform", "cBPF to eBPF Migration Advisor", "low", ["SO_ATTACH_FILTER"], "ebpf-platform", "cbpf-migrate"),
  feat(101, "app-behaviour", "Application Fingerprint Builder", "high", ["strace","bpftrace"], "app-behaviour", "fingerprint"),
  feat(102, "app-behaviour", "Filesystem Access Heatmap", "medium", ["fanotify"], "app-behaviour", "fs-heatmap"),
  feat(103, "app-behaviour", "Network Destination Map", "medium", ["ss -tp"], "app-behaviour", "net-dest"),
  feat(104, "app-behaviour", "Memory Allocation Pattern Analyser", "medium", ["/proc/*/smaps"], "app-behaviour", "mem-pattern"),
  feat(105, "app-behaviour", "Library Call Frequency Analyser", "medium", ["ltrace"], "app-behaviour", "ltrace"),
  feat(106, "app-behaviour", "CPU Branch Mispredict Tracker", "medium", ["perf branch-misses"], "app-behaviour", "branch-misp"),
  feat(107, "app-behaviour", "Application CPU Affinity Profiler", "medium", ["/proc/*/stat"], "app-behaviour", "affinity"),
  feat(108, "app-behaviour", "IPC Rate Analyser", "low", ["perf instructions,cycles"], "app-behaviour", "ipc-rate"),
  feat(109, "app-behaviour", "Application Latency Histogram", "high", ["perf probe"], "app-behaviour", "latency-hist"),
  feat(110, "app-behaviour", "Startup Time Decomposer", "medium", ["LD_DEBUG","strace"], "app-behaviour", "startup"),
]);

export function getFeatureById(id) {
  return LINUX_V4_FEATURES.find(f => f.id === id) ?? null;
}

export function listBySubsystem(subsystem) {
  return LINUX_V4_FEATURES.filter(f => f.subsystem === subsystem);
}

export function countImplemented() {
  const total = LINUX_V4_FEATURES.length;
  const implemented = LINUX_V4_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };
export default LINUX_V4_FEATURES;
