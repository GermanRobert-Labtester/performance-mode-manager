// Catalog of 160 Linux deep-diagnostics features (Second 150+ brainstorm).

const SUBSYSTEMS = Object.freeze([
  'scheduling', 'tracing', 'pam-ssh', 'quota-coredump', 'qos-logging',
  'numa-io', 'cgroup-memory', 'network-package', 'hardening-shell', 'cross-subsystem',
]);

function feat(id, subsystem, title, complexity, interfaces, moduleKey, collector) {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

/** Feature IDs with live collector wiring in linux-deep modules. */
export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51,
  52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71,
  72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96,
  97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107,
  108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125,
  126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150,
  151, 152, 153, 154, 155, 156, 157, 158, 159, 160,
]));

export const LINUX_DEEP_FEATURES = Object.freeze([
  // 1–10 scheduling
  feat(1, 'scheduling', 'Scheduling policy inspector', 'medium', ['proc', 'schedstat'], 'scheduling', 'inspectSchedulingPolicies'),
  feat(2, 'scheduling', 'RT throttle monitor', 'medium', ['sysctl', 'journal'], 'scheduling', 'monitorRtThrottle'),
  feat(3, 'scheduling', 'Deadline admission advisor', 'high', ['proc/sched'], 'scheduling', 'adviseDeadlineAdmission'),
  feat(4, 'scheduling', 'PREEMPT_RT detector', 'low', ['config', 'uname'], 'scheduling', 'checkPreemptRt'),
  feat(5, 'scheduling', 'CPU isolation validator', 'medium', ['cmdline', 'proc/status'], 'scheduling', 'validateCpuIsolation'),
  feat(6, 'scheduling', 'Nice weight impact simulator', 'low', ['pure'], 'scheduling', 'simulateNiceImpact'),
  feat(7, 'scheduling', 'Scheduler stats snapshot', 'low', ['schedstat'], 'scheduling', 'buildSchedulerSnapshot'),
  feat(8, 'scheduling', 'CFS bandwidth pressure', 'medium', ['cgroup', 'proc'], 'scheduling', 'inspectSchedulingPolicies'),
  feat(9, 'scheduling', 'Context switch churn ranking', 'low', ['proc/stat'], 'scheduling', 'inspectSchedulingPolicies'),
  feat(10, 'scheduling', 'Autogroup session fairness', 'medium', ['proc', 'sysctl'], 'scheduling', 'buildSchedulerSnapshot'),

  // 11–20 tracing / bpftrace
  feat(11, 'tracing', 'Syscall latency trace suite', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(12, 'tracing', 'Scheduler wakeup latency trace', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(13, 'tracing', 'Lock contention probe', 'high', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(14, 'tracing', 'Curated bpftrace script library', 'low', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(15, 'tracing', 'Large malloc allocation tracer', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(16, 'tracing', 'Fanotify event rate monitor', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(17, 'tracing', 'Run-queue latency histogram', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(18, 'tracing', 'Off-CPU stack sampling hint', 'high', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(19, 'tracing', 'Block I/O latency by PID', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),
  feat(20, 'tracing', 'IRQ handler duration trace', 'medium', ['bpftrace'], 'tracing', 'bpftraceLibrary'),

  // 21–36 PAM / SSH
  feat(21, 'pam-ssh', 'PAM stack visualizer', 'medium', ['etc/pam.d'], 'pam-ssh', 'visualizePamStacks'),
  feat(22, 'pam-ssh', 'PAM denial parser', 'medium', ['journal'], 'pam-ssh', 'parsePamDenials'),
  feat(23, 'pam-ssh', 'PAM safety validator', 'medium', ['etc/pam.d'], 'pam-ssh', 'validatePamSafety'),
  feat(24, 'pam-ssh', 'Faillock lockout status', 'low', ['faillock'], 'pam-ssh', 'faillockStatus'),
  feat(25, 'pam-ssh', 'Password policy audit', 'medium', ['login.defs', 'pwquality'], 'pam-ssh', 'auditPasswordPolicy'),
  feat(26, 'pam-ssh', 'Session limits inspector', 'low', ['limits.conf'], 'pam-ssh', 'inspectSessionLimits'),
  feat(27, 'pam-ssh', 'SSSD health check', 'medium', ['systemctl', 'sssctl'], 'pam-ssh', 'checkSssdHealth'),
  feat(28, 'pam-ssh', 'sshd_config scorer', 'medium', ['sshd_config'], 'pam-ssh', 'scoreSshConfig'),
  feat(29, 'pam-ssh', 'SSH authorized_keys inventory', 'low', ['~/.ssh'], 'pam-ssh', 'inventorySshKeys'),
  feat(30, 'pam-ssh', 'Fail2ban tuning advisor', 'medium', ['fail2ban'], 'pam-ssh', 'tuneFail2ban'),
  feat(31, 'pam-ssh', 'SSH audit log parser', 'medium', ['journal', 'auth.log'], 'pam-ssh', 'parseSshAuditLog'),
  feat(32, 'pam-ssh', 'ProxyJump topology map', 'low', ['ssh_config'], 'pam-ssh', 'mapProxyJumpTopology'),
  feat(33, 'pam-ssh', 'SSH host key posture', 'low', ['sshd_config'], 'pam-ssh', 'scoreSshConfig'),
  feat(34, 'pam-ssh', 'PAM module ordering risks', 'medium', ['etc/pam.d'], 'pam-ssh', 'validatePamSafety'),
  feat(35, 'pam-ssh', 'SSH cipher/MAC baseline', 'medium', ['sshd -T'], 'pam-ssh', 'scoreSshConfig'),
  feat(36, 'pam-ssh', 'sudoers PAM integration hint', 'low', ['sudoers'], 'pam-ssh', 'visualizePamStacks'),

  // 37–51 quota / coredump
  feat(37, 'quota-coredump', 'Filesystem quota dashboard', 'medium', ['repquota', 'xfs_quota'], 'quota-coredump', 'quotaDashboard'),
  feat(38, 'quota-coredump', 'Inode exhaustion warning', 'medium', ['df', 'statfs'], 'quota-coredump', 'inodeExhaustionWarning'),
  feat(39, 'quota-coredump', 'Crash history timeline', 'low', ['coredumpctl'], 'quota-coredump', 'crashHistory'),
  feat(40, 'quota-coredump', 'Crash frequency analyzer', 'medium', ['coredumpctl', 'journal'], 'quota-coredump', 'crashFrequency'),
  feat(41, 'quota-coredump', 'Coredump storage budget', 'low', ['coredump.conf'], 'quota-coredump', 'coredumpBudget'),
  feat(42, 'quota-coredump', 'Project/group quota hints', 'medium', ['repquota'], 'quota-coredump', 'quotaDashboard'),
  feat(43, 'quota-coredump', 'Kernel oops pattern matcher', 'high', ['dmesg', 'journal'], 'quota-coredump', 'kernelOopsPatterns'),
  feat(44, 'quota-coredump', 'ABRT spool inventory', 'low', ['/var/spool/abrt'], 'quota-coredump', 'crashHistory'),
  feat(45, 'quota-coredump', 'systemd-coredump limits', 'low', ['coredump.conf'], 'quota-coredump', 'coredumpBudget'),
  feat(46, 'quota-coredump', 'Core ulimit vs systemd', 'medium', ['limits', 'coredump'], 'quota-coredump', 'coredumpBudget'),
  feat(47, 'quota-coredump', 'Segfault comm ranking', 'low', ['journal'], 'quota-coredump', 'crashFrequency'),
  feat(48, 'quota-coredump', 'Reserved block awareness (ext4)', 'low', ['tune2fs'], 'quota-coredump', 'inodeExhaustionWarning'),
  feat(49, 'quota-coredump', 'XFS realtime quota slice', 'medium', ['xfs_quota'], 'quota-coredump', 'quotaDashboard'),
  feat(50, 'quota-coredump', 'Apport crash reporter state', 'low', ['apport'], 'quota-coredump', 'crashHistory'),
  feat(51, 'quota-coredump', 'OOM vs coredump correlation', 'medium', ['journal'], 'quota-coredump', 'crashFrequency'),

  // 52–71 QoS / logging
  feat(52, 'qos-logging', 'Bufferbloat score', 'medium', ['tc', 'ping'], 'qos-logging', 'bufferbloatScore'),
  feat(53, 'qos-logging', 'Qdisc inventory', 'low', ['tc'], 'qos-logging', 'listQdiscs'),
  feat(54, 'qos-logging', 'Log pipeline map', 'medium', ['journald', 'rsyslog'], 'qos-logging', 'logPipelineMap'),
  feat(55, 'qos-logging', 'Log retention planner', 'low', ['journald.conf'], 'qos-logging', 'logRetentionPlanner'),
  feat(56, 'qos-logging', 'High-frequency log detector', 'medium', ['journal'], 'qos-logging', 'highFrequencyLogDetector'),
  feat(57, 'qos-logging', 'auditd rule coverage', 'medium', ['audit.rules'], 'qos-logging', 'auditRuleCoverage'),
  feat(58, 'qos-logging', 'Login session timeline', 'low', ['journal', 'wtmp'], 'qos-logging', 'loginSessionTimeline'),
  feat(59, 'qos-logging', 'Log integrity verify', 'high', ['journalctl --verify'], 'qos-logging', 'logIntegrityVerify'),
  feat(60, 'qos-logging', 'Syslog severity heatmap', 'medium', ['journal'], 'qos-logging', 'syslogSeverityHeatmap'),
  feat(61, 'qos-logging', 'FQ-CoDel vs cake advisor', 'medium', ['tc'], 'qos-logging', 'listQdiscs'),
  feat(62, 'qos-logging', 'Journal vacuum pressure', 'low', ['journalctl --disk-usage'], 'qos-logging', 'logRetentionPlanner'),
  feat(63, 'qos-logging', 'rsyslog forwarder health', 'medium', ['rsyslog.conf'], 'qos-logging', 'logPipelineMap'),
  feat(64, 'qos-logging', 'Audit syscall noise ratio', 'medium', ['aureport'], 'qos-logging', 'auditRuleCoverage'),
  feat(65, 'qos-logging', 'Failed sudo timeline', 'low', ['journal'], 'qos-logging', 'loginSessionTimeline'),
  feat(66, 'qos-logging', 'Repeated auth failure burst', 'medium', ['journal'], 'qos-logging', 'highFrequencyLogDetector'),
  feat(67, 'qos-logging', 'Kernel printk rate limit state', 'low', ['sysctl'], 'qos-logging', 'syslogSeverityHeatmap'),
  feat(68, 'qos-logging', 'Logrotate overlap detector', 'low', ['logrotate.d'], 'qos-logging', 'logRetentionPlanner'),
  feat(69, 'qos-logging', 'Persistent journal vs volatile', 'low', ['journald'], 'qos-logging', 'logPipelineMap'),
  feat(70, 'qos-logging', 'Audit immutable mode check', 'low', ['auditd'], 'qos-logging', 'auditRuleCoverage'),
  feat(71, 'qos-logging', 'Emergency sync kernel messages', 'medium', ['dmesg'], 'qos-logging', 'syslogSeverityHeatmap'),

  // 72–96 NUMA / I/O
  feat(72, 'numa-io', 'NUMA topology map', 'low', ['numactl', 'sysfs'], 'numa-io', 'numaTopology'),
  feat(73, 'numa-io', 'NUMA imbalance scorer', 'medium', ['numastat'], 'numa-io', 'numaImbalance'),
  feat(74, 'numa-io', 'Auto-NUMA policy state', 'low', ['sysctl'], 'numa-io', 'autoNumaState'),
  feat(75, 'numa-io', 'L3 cache domain map', 'medium', ['sysfs'], 'numa-io', 'l3CacheDomains'),
  feat(76, 'numa-io', 'Block scheduler comparison', 'low', ['sysfs/block'], 'numa-io', 'blockSchedulerCompare'),
  feat(77, 'numa-io', 'io_uring usage scanner', 'medium', ['proc'], 'numa-io', 'ioUringScanner'),
  feat(78, 'numa-io', 'inotify watch budget', 'low', ['sysctl', 'proc'], 'numa-io', 'inotifyBudget'),
  feat(79, 'numa-io', 'THP activity hint', 'medium', ['vmstat'], 'numa-io', 'numaImbalance'),
  feat(80, 'numa-io', 'Hugepage allocation state', 'low', ['meminfo'], 'numa-io', 'numaTopology'),
  feat(81, 'numa-io', 'NVMe queue depth map', 'medium', ['sysfs'], 'numa-io', 'blockSchedulerCompare'),
  feat(82, 'numa-io', 'Readahead telemetry', 'low', ['block'], 'numa-io', 'blockSchedulerCompare'),
  feat(83, 'numa-io', 'Dirty page writeback pressure', 'medium', ['vmstat'], 'numa-io', 'numaImbalance'),
  feat(84, 'numa-io', 'IRQ vs NUMA affinity', 'medium', ['proc/irq'], 'numa-io', 'numaTopology'),
  feat(85, 'numa-io', 'Swap NUMA locality', 'low', ['numastat'], 'numa-io', 'numaImbalance'),
  feat(86, 'numa-io', 'BFQ vs mq-deadline hint', 'low', ['sysfs'], 'numa-io', 'blockSchedulerCompare'),
  feat(87, 'numa-io', 'Direct-IO vs buffered ratio', 'medium', ['proc/pid/io'], 'numa-io', 'ioUringScanner'),
  feat(88, 'numa-io', 'Epoll busy-loop detector', 'medium', ['proc'], 'numa-io', 'ioUringScanner'),
  feat(89, 'numa-io', 'AIO context usage', 'low', ['/proc/sys/fs/aio-max-nr'], 'numa-io', 'inotifyBudget'),
  feat(90, 'numa-io', 'Fstrim schedule advisor', 'low', ['systemd-timer'], 'numa-io', 'blockSchedulerCompare'),
  feat(91, 'numa-io', 'Btrfs balance hint', 'medium', ['btrfs'], 'numa-io', 'blockSchedulerCompare'),
  feat(92, 'numa-io', 'XFS fragmentation signal', 'medium', ['xfs_spaceman'], 'numa-io', 'blockSchedulerCompare'),
  feat(93, 'numa-io', 'Loop device backing latency', 'low', ['losetup'], 'numa-io', 'blockSchedulerCompare'),
  feat(94, 'numa-io', 'MD RAID sync progress', 'low', ['mdstat'], 'numa-io', 'blockSchedulerCompare'),
  feat(95, 'numa-io', 'Zswap effectiveness', 'low', ['sysfs/zswap'], 'numa-io', 'autoNumaState'),
  feat(96, 'numa-io', 'Memory tiering (DRAM/NVM)', 'high', ['dax', 'numa'], 'numa-io', 'numaTopology'),

  // 97–107 cgroup / memory (collected via numa-io extension)
  feat(97, 'cgroup-memory', 'cgroup v2 hierarchy map', 'medium', ['cgroupfs'], 'numa-io', 'cgroupMemoryExtension'),
  feat(98, 'cgroup-memory', 'PSI memory stall monitor', 'low', ['psi'], 'numa-io', 'cgroupMemoryExtension'),
  feat(99, 'cgroup-memory', 'PSI CPU/IO aggregate', 'low', ['psi'], 'numa-io', 'cgroupMemoryExtension'),
  feat(100, 'cgroup-memory', 'Memory pressure level', 'medium', ['cgroup'], 'numa-io', 'cgroupMemoryExtension'),
  feat(101, 'cgroup-memory', 'Swappiness advisor', 'low', ['sysctl'], 'numa-io', 'cgroupMemoryExtension'),
  feat(102, 'cgroup-memory', 'VFS cache pressure ratio', 'low', ['sysctl'], 'numa-io', 'cgroupMemoryExtension'),
  feat(103, 'cgroup-memory', 'Dentry cache usage', 'low', ['slabinfo'], 'numa-io', 'cgroupMemoryExtension'),
  feat(104, 'cgroup-memory', 'Mount option risk scan', 'medium', ['mount'], 'numa-io', 'cgroupMemoryExtension'),
  feat(105, 'cgroup-memory', 'User slice memory cap', 'medium', ['cgroup'], 'numa-io', 'cgroupMemoryExtension'),
  feat(106, 'cgroup-memory', 'OOM group policy audit', 'medium', ['cgroup'], 'numa-io', 'cgroupMemoryExtension'),
  feat(107, 'cgroup-memory', 'Memory.high breach timeline', 'medium', ['cgroup.events'], 'numa-io', 'cgroupMemoryExtension'),

  // 108–125 network / packages
  feat(108, 'network-package', 'NIC error counter dashboard', 'low', ['ethtool', 'sysfs'], 'network-package', 'nicErrorCounters'),
  feat(109, 'network-package', 'TCP state breakdown', 'low', ['/proc/net/tcp'], 'network-package', 'tcpStateBreakdown'),
  feat(110, 'network-package', 'Conntrack table health', 'medium', ['nf_conntrack'], 'network-package', 'conntrackHealth'),
  feat(111, 'network-package', 'TCP retransmit monitor', 'medium', ['snmp', 'ss'], 'network-package', 'retransmitMonitor'),
  feat(112, 'network-package', 'Unified package inventory', 'low', ['rpm/dpkg'], 'network-package', 'unifiedPackageInventory'),
  feat(113, 'network-package', 'Orphaned package detector', 'medium', ['package-manager'], 'network-package', 'orphanedPackages'),
  feat(114, 'network-package', 'Snap confinement audit', 'medium', ['snap'], 'network-package', 'snapConfinement'),
  feat(115, 'network-package', 'Listening socket risk scan', 'medium', ['ss'], 'network-package', 'tcpStateBreakdown'),
  feat(116, 'network-package', 'UDP buffer exhaustion', 'low', ['snmp'], 'network-package', 'nicErrorCounters'),
  feat(117, 'network-package', 'TCP SYN backlog pressure', 'medium', ['sysctl'], 'network-package', 'tcpStateBreakdown'),
  feat(118, 'network-package', 'Reverse path filter state', 'low', ['sysctl'], 'network-package', 'conntrackHealth'),
  feat(119, 'network-package', 'Flatpak runtime inventory', 'low', ['flatpak'], 'network-package', 'unifiedPackageInventory'),
  feat(120, 'network-package', 'Stale repo metadata', 'low', ['dnf/apt'], 'network-package', 'orphanedPackages'),
  feat(121, 'network-package', 'Kernel module vs package drift', 'medium', ['kmod', 'rpm'], 'network-package', 'unifiedPackageInventory'),
  feat(122, 'network-package', 'AppImage mount footprint', 'low', ['mount'], 'network-package', 'snapConfinement'),
  feat(123, 'network-package', 'Nftables ct timeout tuning', 'medium', ['nft'], 'network-package', 'conntrackHealth'),
  feat(124, 'network-package', 'TCP fast open state', 'low', ['sysctl'], 'network-package', 'retransmitMonitor'),
  feat(125, 'network-package', 'Package conflict resolver hint', 'medium', ['rpm -V'], 'network-package', 'orphanedPackages'),

  // 126–150 hardening / shell
  feat(126, 'hardening-shell', 'Kernel hardening advisor', 'medium', ['sysctl', 'config'], 'hardening-shell', 'kernelHardeningAdvisor'),
  feat(127, 'hardening-shell', 'SUID/SGID audit', 'medium', ['find'], 'hardening-shell', 'suidSgidAudit'),
  feat(128, 'hardening-shell', 'World-writable scan', 'low', ['find'], 'hardening-shell', 'worldWritableScan'),
  feat(129, 'hardening-shell', 'PATH integrity audit', 'low', ['env'], 'hardening-shell', 'pathIntegrityAudit'),
  feat(130, 'hardening-shell', 'Environment secret leak scan', 'medium', ['proc/environ'], 'hardening-shell', 'envSecretLeakScan'),
  feat(131, 'hardening-shell', 'Shell history audit', 'low', ['~/.bash_history'], 'hardening-shell', 'shellHistoryAudit'),
  feat(132, 'hardening-shell', 'tmux session inventory', 'low', ['tmux'], 'hardening-shell', 'tmuxInventory'),
  feat(133, 'hardening-shell', 'XDG base dir compliance', 'low', ['env', 'xdg'], 'hardening-shell', 'xdgCompliance'),
  feat(134, 'hardening-shell', 'systemd user session map', 'low', ['loginctl'], 'hardening-shell', 'systemdUserSession'),
  feat(135, 'hardening-shell', 'WiFi regulatory domain', 'low', ['iw reg'], 'hardening-shell', 'wifiRegDomain'),
  feat(136, 'hardening-shell', 'rfkill switch state', 'low', ['rfkill'], 'hardening-shell', 'rfkillState'),
  feat(137, 'hardening-shell', 'KASLR / KPTI posture', 'low', ['cpuinfo', 'cmdline'], 'hardening-shell', 'kernelHardeningAdvisor'),
  feat(138, 'hardening-shell', 'Unprivileged BPF lockdown', 'medium', ['sysctl'], 'hardening-shell', 'kernelHardeningAdvisor'),
  feat(139, 'hardening-shell', 'Sticky bit directory audit', 'low', ['find'], 'hardening-shell', 'worldWritableScan'),
  feat(140, 'hardening-shell', 'LD_* hijack risk', 'medium', ['env'], 'hardening-shell', 'pathIntegrityAudit'),
  feat(141, 'hardening-shell', 'Shell rc injection scan', 'low', ['dotfiles'], 'hardening-shell', 'shellHistoryAudit'),
  feat(142, 'hardening-shell', 'SSH agent forwarding exposure', 'low', ['env'], 'hardening-shell', 'envSecretLeakScan'),
  feat(143, 'hardening-shell', 'Desktop portal exposure', 'low', ['xdg-portal'], 'hardening-shell', 'xdgCompliance'),
  feat(144, 'hardening-shell', 'Lingering user services', 'low', ['loginctl'], 'hardening-shell', 'systemdUserSession'),
  feat(145, 'hardening-shell', 'Bluetooth discoverability', 'low', ['bluetoothctl'], 'hardening-shell', 'rfkillState'),
  feat(146, 'hardening-shell', 'Core pattern injection risk', 'low', ['sysctl'], 'hardening-shell', 'kernelHardeningAdvisor'),
  feat(147, 'hardening-shell', 'Capabilities bounding set', 'medium', ['proc/status'], 'hardening-shell', 'suidSgidAudit'),
  feat(148, 'hardening-shell', 'Secure umask defaults', 'low', ['pam', 'profile'], 'hardening-shell', 'shellHistoryAudit'),
  feat(149, 'hardening-shell', 'Firejail/profile hint', 'medium', ['firejail'], 'hardening-shell', 'pathIntegrityAudit'),
  feat(150, 'hardening-shell', 'Kernel lockdown mode', 'medium', ['/sys/kernel/security/lockdown'], 'hardening-shell', 'kernelHardeningAdvisor'),

  // 151–160 cross-subsystem
  feat(151, 'cross-subsystem', 'System risk dashboard', 'high', ['aggregate'], 'cross-subsystem', 'systemRiskDashboard'),
  feat(152, 'cross-subsystem', 'Performance regression investigator', 'high', ['history'], 'cross-subsystem', 'performanceRegressionInvestigator'),
  feat(153, 'cross-subsystem', 'Workload classifier', 'medium', ['proc', 'cgroup'], 'cross-subsystem', 'workloadClassifier'),
  feat(154, 'cross-subsystem', 'Natural language explainer', 'medium', ['nlp'], 'cross-subsystem', 'naturalLanguageExplainer'),
  feat(155, 'cross-subsystem', 'Change impact predictor', 'medium', ['impact-db'], 'cross-subsystem', 'changeImpactPredictor'),
  feat(156, 'cross-subsystem', 'Hardware lifecycle advisor', 'medium', ['smart', 'fwupd'], 'cross-subsystem', 'hardwareLifecycleAdvisor'),
  feat(157, 'cross-subsystem', 'Container breakout scanner', 'high', ['docker', 'proc'], 'cross-subsystem', 'containerBreakoutScanner'),
  feat(158, 'cross-subsystem', 'Subsystem correlation graph', 'high', ['aggregate'], 'cross-subsystem', 'systemRiskDashboard'),
  feat(159, 'cross-subsystem', 'Remediation priority queue', 'medium', ['aggregate'], 'cross-subsystem', 'systemRiskDashboard'),
  feat(160, 'cross-subsystem', 'Executive health summary', 'low', ['aggregate'], 'cross-subsystem', 'naturalLanguageExplainer'),
]);

export function getFeatureById(id) {
  const n = Number.parseInt(id, 10);
  return LINUX_DEEP_FEATURES.find(f => f.id === n) ?? null;
}

export function listBySubsystem(subsystem) {
  const key = String(subsystem ?? '').trim();
  if (!key) return [...LINUX_DEEP_FEATURES];
  return LINUX_DEEP_FEATURES.filter(f => f.subsystem === key);
}

export function listByModule(moduleKey) {
  const key = String(moduleKey ?? '').trim();
  if (!key) return [...LINUX_DEEP_FEATURES];
  return LINUX_DEEP_FEATURES.filter(f => f.moduleKey === key);
}

export function countImplemented() {
  const total = LINUX_DEEP_FEATURES.length;
  const implemented = LINUX_DEEP_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };