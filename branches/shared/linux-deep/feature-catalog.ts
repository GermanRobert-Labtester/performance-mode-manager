// Catalog of 160 Linux deep-diagnostics features (Second 150+ brainstorm).

const SUBSYSTEMS = Object.freeze([
  'scheduling', 'tracing', 'pam-ssh', 'quota-coredump', 'qos-logging',
  'numa-io', 'cgroup-memory', 'network-package', 'hardening-shell', 'cross-subsystem',
] as const);

export type LinuxDeepSubsystem = typeof SUBSYSTEMS[number];
export type LinuxDeepFeatureComplexity = 'low' | 'medium' | 'high';
export interface LinuxDeepFeatureMeta {
  readonly id: number;
  readonly subsystem: LinuxDeepSubsystem;
  readonly title: string;
  readonly complexity: LinuxDeepFeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxDeepSubsystem;
  readonly collector: string;
}

type FeatArgs = {
  readonly id: number;
  readonly subsystem: LinuxDeepSubsystem;
  readonly title: string;
  readonly complexity: LinuxDeepFeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxDeepSubsystem;
  readonly collector: string;
};

function feat({ id, subsystem, title, complexity, interfaces, moduleKey, collector }: FeatArgs): LinuxDeepFeatureMeta {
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

export const LINUX_DEEP_FEATURES: readonly LinuxDeepFeatureMeta[] = Object.freeze([
  // 1–10 scheduling
  feat({ id: 1, subsystem: 'scheduling', title: 'Scheduling policy inspector', complexity: 'medium', interfaces: ['proc', 'schedstat'], moduleKey: 'scheduling', collector: 'inspectSchedulingPolicies' }),
  feat({ id: 2, subsystem: 'scheduling', title: 'RT throttle monitor', complexity: 'medium', interfaces: ['sysctl', 'journal'], moduleKey: 'scheduling', collector: 'monitorRtThrottle' }),
  feat({ id: 3, subsystem: 'scheduling', title: 'Deadline admission advisor', complexity: 'high', interfaces: ['proc/sched'], moduleKey: 'scheduling', collector: 'adviseDeadlineAdmission' }),
  feat({ id: 4, subsystem: 'scheduling', title: 'PREEMPT_RT detector', complexity: 'low', interfaces: ['config', 'uname'], moduleKey: 'scheduling', collector: 'checkPreemptRt' }),
  feat({ id: 5, subsystem: 'scheduling', title: 'CPU isolation validator', complexity: 'medium', interfaces: ['cmdline', 'proc/status'], moduleKey: 'scheduling', collector: 'validateCpuIsolation' }),
  feat({ id: 6, subsystem: 'scheduling', title: 'Nice weight impact simulator', complexity: 'low', interfaces: ['pure'], moduleKey: 'scheduling', collector: 'simulateNiceImpact' }),
  feat({ id: 7, subsystem: 'scheduling', title: 'Scheduler stats snapshot', complexity: 'low', interfaces: ['schedstat'], moduleKey: 'scheduling', collector: 'buildSchedulerSnapshot' }),
  feat({ id: 8, subsystem: 'scheduling', title: 'CFS bandwidth pressure', complexity: 'medium', interfaces: ['cgroup', 'proc'], moduleKey: 'scheduling', collector: 'inspectSchedulingPolicies' }),
  feat({ id: 9, subsystem: 'scheduling', title: 'Context switch churn ranking', complexity: 'low', interfaces: ['proc/stat'], moduleKey: 'scheduling', collector: 'inspectSchedulingPolicies' }),
  feat({ id: 10, subsystem: 'scheduling', title: 'Autogroup session fairness', complexity: 'medium', interfaces: ['proc', 'sysctl'], moduleKey: 'scheduling', collector: 'buildSchedulerSnapshot' }),

  // 11–20 tracing / bpftrace
  feat({ id: 11, subsystem: 'tracing', title: 'Syscall latency trace suite', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 12, subsystem: 'tracing', title: 'Scheduler wakeup latency trace', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 13, subsystem: 'tracing', title: 'Lock contention probe', complexity: 'high', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 14, subsystem: 'tracing', title: 'Curated bpftrace script library', complexity: 'low', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 15, subsystem: 'tracing', title: 'Large malloc allocation tracer', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 16, subsystem: 'tracing', title: 'Fanotify event rate monitor', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 17, subsystem: 'tracing', title: 'Run-queue latency histogram', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 18, subsystem: 'tracing', title: 'Off-CPU stack sampling hint', complexity: 'high', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 19, subsystem: 'tracing', title: 'Block I/O latency by PID', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),
  feat({ id: 20, subsystem: 'tracing', title: 'IRQ handler duration trace', complexity: 'medium', interfaces: ['bpftrace'], moduleKey: 'tracing', collector: 'bpftraceLibrary' }),

  // 21–36 PAM / SSH
  feat({ id: 21, subsystem: 'pam-ssh', title: 'PAM stack visualizer', complexity: 'medium', interfaces: ['etc/pam.d'], moduleKey: 'pam-ssh', collector: 'visualizePamStacks' }),
  feat({ id: 22, subsystem: 'pam-ssh', title: 'PAM denial parser', complexity: 'medium', interfaces: ['journal'], moduleKey: 'pam-ssh', collector: 'parsePamDenials' }),
  feat({ id: 23, subsystem: 'pam-ssh', title: 'PAM safety validator', complexity: 'medium', interfaces: ['etc/pam.d'], moduleKey: 'pam-ssh', collector: 'validatePamSafety' }),
  feat({ id: 24, subsystem: 'pam-ssh', title: 'Faillock lockout status', complexity: 'low', interfaces: ['faillock'], moduleKey: 'pam-ssh', collector: 'faillockStatus' }),
  feat({ id: 25, subsystem: 'pam-ssh', title: 'Password policy audit', complexity: 'medium', interfaces: ['login.defs', 'pwquality'], moduleKey: 'pam-ssh', collector: 'auditPasswordPolicy' }),
  feat({ id: 26, subsystem: 'pam-ssh', title: 'Session limits inspector', complexity: 'low', interfaces: ['limits.conf'], moduleKey: 'pam-ssh', collector: 'inspectSessionLimits' }),
  feat({ id: 27, subsystem: 'pam-ssh', title: 'SSSD health check', complexity: 'medium', interfaces: ['systemctl', 'sssctl'], moduleKey: 'pam-ssh', collector: 'checkSssdHealth' }),
  feat({ id: 28, subsystem: 'pam-ssh', title: 'sshd_config scorer', complexity: 'medium', interfaces: ['sshd_config'], moduleKey: 'pam-ssh', collector: 'scoreSshConfig' }),
  feat({ id: 29, subsystem: 'pam-ssh', title: 'SSH authorized_keys inventory', complexity: 'low', interfaces: ['~/.ssh'], moduleKey: 'pam-ssh', collector: 'inventorySshKeys' }),
  feat({ id: 30, subsystem: 'pam-ssh', title: 'Fail2ban tuning advisor', complexity: 'medium', interfaces: ['fail2ban'], moduleKey: 'pam-ssh', collector: 'tuneFail2ban' }),
  feat({ id: 31, subsystem: 'pam-ssh', title: 'SSH audit log parser', complexity: 'medium', interfaces: ['journal', 'auth.log'], moduleKey: 'pam-ssh', collector: 'parseSshAuditLog' }),
  feat({ id: 32, subsystem: 'pam-ssh', title: 'ProxyJump topology map', complexity: 'low', interfaces: ['ssh_config'], moduleKey: 'pam-ssh', collector: 'mapProxyJumpTopology' }),
  feat({ id: 33, subsystem: 'pam-ssh', title: 'SSH host key posture', complexity: 'low', interfaces: ['sshd_config'], moduleKey: 'pam-ssh', collector: 'scoreSshConfig' }),
  feat({ id: 34, subsystem: 'pam-ssh', title: 'PAM module ordering risks', complexity: 'medium', interfaces: ['etc/pam.d'], moduleKey: 'pam-ssh', collector: 'validatePamSafety' }),
  feat({ id: 35, subsystem: 'pam-ssh', title: 'SSH cipher/MAC baseline', complexity: 'medium', interfaces: ['sshd -T'], moduleKey: 'pam-ssh', collector: 'scoreSshConfig' }),
  feat({ id: 36, subsystem: 'pam-ssh', title: 'sudoers PAM integration hint', complexity: 'low', interfaces: ['sudoers'], moduleKey: 'pam-ssh', collector: 'visualizePamStacks' }),

  // 37–51 quota / coredump
  feat({ id: 37, subsystem: 'quota-coredump', title: 'Filesystem quota dashboard', complexity: 'medium', interfaces: ['repquota', 'xfs_quota'], moduleKey: 'quota-coredump', collector: 'quotaDashboard' }),
  feat({ id: 38, subsystem: 'quota-coredump', title: 'Inode exhaustion warning', complexity: 'medium', interfaces: ['df', 'statfs'], moduleKey: 'quota-coredump', collector: 'inodeExhaustionWarning' }),
  feat({ id: 39, subsystem: 'quota-coredump', title: 'Crash history timeline', complexity: 'low', interfaces: ['coredumpctl'], moduleKey: 'quota-coredump', collector: 'crashHistory' }),
  feat({ id: 40, subsystem: 'quota-coredump', title: 'Crash frequency analyzer', complexity: 'medium', interfaces: ['coredumpctl', 'journal'], moduleKey: 'quota-coredump', collector: 'crashFrequency' }),
  feat({ id: 41, subsystem: 'quota-coredump', title: 'Coredump storage budget', complexity: 'low', interfaces: ['coredump.conf'], moduleKey: 'quota-coredump', collector: 'coredumpBudget' }),
  feat({ id: 42, subsystem: 'quota-coredump', title: 'Project/group quota hints', complexity: 'medium', interfaces: ['repquota'], moduleKey: 'quota-coredump', collector: 'quotaDashboard' }),
  feat({ id: 43, subsystem: 'quota-coredump', title: 'Kernel oops pattern matcher', complexity: 'high', interfaces: ['dmesg', 'journal'], moduleKey: 'quota-coredump', collector: 'kernelOopsPatterns' }),
  feat({ id: 44, subsystem: 'quota-coredump', title: 'ABRT spool inventory', complexity: 'low', interfaces: ['/var/spool/abrt'], moduleKey: 'quota-coredump', collector: 'crashHistory' }),
  feat({ id: 45, subsystem: 'quota-coredump', title: 'systemd-coredump limits', complexity: 'low', interfaces: ['coredump.conf'], moduleKey: 'quota-coredump', collector: 'coredumpBudget' }),
  feat({ id: 46, subsystem: 'quota-coredump', title: 'Core ulimit vs systemd', complexity: 'medium', interfaces: ['limits', 'coredump'], moduleKey: 'quota-coredump', collector: 'coredumpBudget' }),
  feat({ id: 47, subsystem: 'quota-coredump', title: 'Segfault comm ranking', complexity: 'low', interfaces: ['journal'], moduleKey: 'quota-coredump', collector: 'crashFrequency' }),
  feat({ id: 48, subsystem: 'quota-coredump', title: 'Reserved block awareness (ext4)', complexity: 'low', interfaces: ['tune2fs'], moduleKey: 'quota-coredump', collector: 'inodeExhaustionWarning' }),
  feat({ id: 49, subsystem: 'quota-coredump', title: 'XFS realtime quota slice', complexity: 'medium', interfaces: ['xfs_quota'], moduleKey: 'quota-coredump', collector: 'quotaDashboard' }),
  feat({ id: 50, subsystem: 'quota-coredump', title: 'Apport crash reporter state', complexity: 'low', interfaces: ['apport'], moduleKey: 'quota-coredump', collector: 'crashHistory' }),
  feat({ id: 51, subsystem: 'quota-coredump', title: 'OOM vs coredump correlation', complexity: 'medium', interfaces: ['journal'], moduleKey: 'quota-coredump', collector: 'crashFrequency' }),

  // 52–71 QoS / logging
  feat({ id: 52, subsystem: 'qos-logging', title: 'Bufferbloat score', complexity: 'medium', interfaces: ['tc', 'ping'], moduleKey: 'qos-logging', collector: 'bufferbloatScore' }),
  feat({ id: 53, subsystem: 'qos-logging', title: 'Qdisc inventory', complexity: 'low', interfaces: ['tc'], moduleKey: 'qos-logging', collector: 'listQdiscs' }),
  feat({ id: 54, subsystem: 'qos-logging', title: 'Log pipeline map', complexity: 'medium', interfaces: ['journald', 'rsyslog'], moduleKey: 'qos-logging', collector: 'logPipelineMap' }),
  feat({ id: 55, subsystem: 'qos-logging', title: 'Log retention planner', complexity: 'low', interfaces: ['journald.conf'], moduleKey: 'qos-logging', collector: 'logRetentionPlanner' }),
  feat({ id: 56, subsystem: 'qos-logging', title: 'High-frequency log detector', complexity: 'medium', interfaces: ['journal'], moduleKey: 'qos-logging', collector: 'highFrequencyLogDetector' }),
  feat({ id: 57, subsystem: 'qos-logging', title: 'auditd rule coverage', complexity: 'medium', interfaces: ['audit.rules'], moduleKey: 'qos-logging', collector: 'auditRuleCoverage' }),
  feat({ id: 58, subsystem: 'qos-logging', title: 'Login session timeline', complexity: 'low', interfaces: ['journal', 'wtmp'], moduleKey: 'qos-logging', collector: 'loginSessionTimeline' }),
  feat({ id: 59, subsystem: 'qos-logging', title: 'Log integrity verify', complexity: 'high', interfaces: ['journalctl --verify'], moduleKey: 'qos-logging', collector: 'logIntegrityVerify' }),
  feat({ id: 60, subsystem: 'qos-logging', title: 'Syslog severity heatmap', complexity: 'medium', interfaces: ['journal'], moduleKey: 'qos-logging', collector: 'syslogSeverityHeatmap' }),
  feat({ id: 61, subsystem: 'qos-logging', title: 'FQ-CoDel vs cake advisor', complexity: 'medium', interfaces: ['tc'], moduleKey: 'qos-logging', collector: 'listQdiscs' }),
  feat({ id: 62, subsystem: 'qos-logging', title: 'Journal vacuum pressure', complexity: 'low', interfaces: ['journalctl --disk-usage'], moduleKey: 'qos-logging', collector: 'logRetentionPlanner' }),
  feat({ id: 63, subsystem: 'qos-logging', title: 'rsyslog forwarder health', complexity: 'medium', interfaces: ['rsyslog.conf'], moduleKey: 'qos-logging', collector: 'logPipelineMap' }),
  feat({ id: 64, subsystem: 'qos-logging', title: 'Audit syscall noise ratio', complexity: 'medium', interfaces: ['aureport'], moduleKey: 'qos-logging', collector: 'auditRuleCoverage' }),
  feat({ id: 65, subsystem: 'qos-logging', title: 'Failed sudo timeline', complexity: 'low', interfaces: ['journal'], moduleKey: 'qos-logging', collector: 'loginSessionTimeline' }),
  feat({ id: 66, subsystem: 'qos-logging', title: 'Repeated auth failure burst', complexity: 'medium', interfaces: ['journal'], moduleKey: 'qos-logging', collector: 'highFrequencyLogDetector' }),
  feat({ id: 67, subsystem: 'qos-logging', title: 'Kernel printk rate limit state', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'qos-logging', collector: 'syslogSeverityHeatmap' }),
  feat({ id: 68, subsystem: 'qos-logging', title: 'Logrotate overlap detector', complexity: 'low', interfaces: ['logrotate.d'], moduleKey: 'qos-logging', collector: 'logRetentionPlanner' }),
  feat({ id: 69, subsystem: 'qos-logging', title: 'Persistent journal vs volatile', complexity: 'low', interfaces: ['journald'], moduleKey: 'qos-logging', collector: 'logPipelineMap' }),
  feat({ id: 70, subsystem: 'qos-logging', title: 'Audit immutable mode check', complexity: 'low', interfaces: ['auditd'], moduleKey: 'qos-logging', collector: 'auditRuleCoverage' }),
  feat({ id: 71, subsystem: 'qos-logging', title: 'Emergency sync kernel messages', complexity: 'medium', interfaces: ['dmesg'], moduleKey: 'qos-logging', collector: 'syslogSeverityHeatmap' }),

  // 72–96 NUMA / I/O
  feat({ id: 72, subsystem: 'numa-io', title: 'NUMA topology map', complexity: 'low', interfaces: ['numactl', 'sysfs'], moduleKey: 'numa-io', collector: 'numaTopology' }),
  feat({ id: 73, subsystem: 'numa-io', title: 'NUMA imbalance scorer', complexity: 'medium', interfaces: ['numastat'], moduleKey: 'numa-io', collector: 'numaImbalance' }),
  feat({ id: 74, subsystem: 'numa-io', title: 'Auto-NUMA policy state', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'numa-io', collector: 'autoNumaState' }),
  feat({ id: 75, subsystem: 'numa-io', title: 'L3 cache domain map', complexity: 'medium', interfaces: ['sysfs'], moduleKey: 'numa-io', collector: 'l3CacheDomains' }),
  feat({ id: 76, subsystem: 'numa-io', title: 'Block scheduler comparison', complexity: 'low', interfaces: ['sysfs/block'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 77, subsystem: 'numa-io', title: 'io_uring usage scanner', complexity: 'medium', interfaces: ['proc'], moduleKey: 'numa-io', collector: 'ioUringScanner' }),
  feat({ id: 78, subsystem: 'numa-io', title: 'inotify watch budget', complexity: 'low', interfaces: ['sysctl', 'proc'], moduleKey: 'numa-io', collector: 'inotifyBudget' }),
  feat({ id: 79, subsystem: 'numa-io', title: 'THP activity hint', complexity: 'medium', interfaces: ['vmstat'], moduleKey: 'numa-io', collector: 'numaImbalance' }),
  feat({ id: 80, subsystem: 'numa-io', title: 'Hugepage allocation state', complexity: 'low', interfaces: ['meminfo'], moduleKey: 'numa-io', collector: 'numaTopology' }),
  feat({ id: 81, subsystem: 'numa-io', title: 'NVMe queue depth map', complexity: 'medium', interfaces: ['sysfs'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 82, subsystem: 'numa-io', title: 'Readahead telemetry', complexity: 'low', interfaces: ['block'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 83, subsystem: 'numa-io', title: 'Dirty page writeback pressure', complexity: 'medium', interfaces: ['vmstat'], moduleKey: 'numa-io', collector: 'numaImbalance' }),
  feat({ id: 84, subsystem: 'numa-io', title: 'IRQ vs NUMA affinity', complexity: 'medium', interfaces: ['proc/irq'], moduleKey: 'numa-io', collector: 'numaTopology' }),
  feat({ id: 85, subsystem: 'numa-io', title: 'Swap NUMA locality', complexity: 'low', interfaces: ['numastat'], moduleKey: 'numa-io', collector: 'numaImbalance' }),
  feat({ id: 86, subsystem: 'numa-io', title: 'BFQ vs mq-deadline hint', complexity: 'low', interfaces: ['sysfs'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 87, subsystem: 'numa-io', title: 'Direct-IO vs buffered ratio', complexity: 'medium', interfaces: ['proc/pid/io'], moduleKey: 'numa-io', collector: 'ioUringScanner' }),
  feat({ id: 88, subsystem: 'numa-io', title: 'Epoll busy-loop detector', complexity: 'medium', interfaces: ['proc'], moduleKey: 'numa-io', collector: 'ioUringScanner' }),
  feat({ id: 89, subsystem: 'numa-io', title: 'AIO context usage', complexity: 'low', interfaces: ['/proc/sys/fs/aio-max-nr'], moduleKey: 'numa-io', collector: 'inotifyBudget' }),
  feat({ id: 90, subsystem: 'numa-io', title: 'Fstrim schedule advisor', complexity: 'low', interfaces: ['systemd-timer'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 91, subsystem: 'numa-io', title: 'Btrfs balance hint', complexity: 'medium', interfaces: ['btrfs'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 92, subsystem: 'numa-io', title: 'XFS fragmentation signal', complexity: 'medium', interfaces: ['xfs_spaceman'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 93, subsystem: 'numa-io', title: 'Loop device backing latency', complexity: 'low', interfaces: ['losetup'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 94, subsystem: 'numa-io', title: 'MD RAID sync progress', complexity: 'low', interfaces: ['mdstat'], moduleKey: 'numa-io', collector: 'blockSchedulerCompare' }),
  feat({ id: 95, subsystem: 'numa-io', title: 'Zswap effectiveness', complexity: 'low', interfaces: ['sysfs/zswap'], moduleKey: 'numa-io', collector: 'autoNumaState' }),
  feat({ id: 96, subsystem: 'numa-io', title: 'Memory tiering (DRAM/NVM)', complexity: 'high', interfaces: ['dax', 'numa'], moduleKey: 'numa-io', collector: 'numaTopology' }),

  // 97–107 cgroup / memory (collected via numa-io extension)
  feat({ id: 97, subsystem: 'cgroup-memory', title: 'cgroup v2 hierarchy map', complexity: 'medium', interfaces: ['cgroupfs'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 98, subsystem: 'cgroup-memory', title: 'PSI memory stall monitor', complexity: 'low', interfaces: ['psi'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 99, subsystem: 'cgroup-memory', title: 'PSI CPU/IO aggregate', complexity: 'low', interfaces: ['psi'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 100, subsystem: 'cgroup-memory', title: 'Memory pressure level', complexity: 'medium', interfaces: ['cgroup'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 101, subsystem: 'cgroup-memory', title: 'Swappiness advisor', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 102, subsystem: 'cgroup-memory', title: 'VFS cache pressure ratio', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 103, subsystem: 'cgroup-memory', title: 'Dentry cache usage', complexity: 'low', interfaces: ['slabinfo'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 104, subsystem: 'cgroup-memory', title: 'Mount option risk scan', complexity: 'medium', interfaces: ['mount'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 105, subsystem: 'cgroup-memory', title: 'User slice memory cap', complexity: 'medium', interfaces: ['cgroup'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 106, subsystem: 'cgroup-memory', title: 'OOM group policy audit', complexity: 'medium', interfaces: ['cgroup'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),
  feat({ id: 107, subsystem: 'cgroup-memory', title: 'Memory.high breach timeline', complexity: 'medium', interfaces: ['cgroup.events'], moduleKey: 'numa-io', collector: 'cgroupMemoryExtension' }),

  // 108–125 network / packages
  feat({ id: 108, subsystem: 'network-package', title: 'NIC error counter dashboard', complexity: 'low', interfaces: ['ethtool', 'sysfs'], moduleKey: 'network-package', collector: 'nicErrorCounters' }),
  feat({ id: 109, subsystem: 'network-package', title: 'TCP state breakdown', complexity: 'low', interfaces: ['/proc/net/tcp'], moduleKey: 'network-package', collector: 'tcpStateBreakdown' }),
  feat({ id: 110, subsystem: 'network-package', title: 'Conntrack table health', complexity: 'medium', interfaces: ['nf_conntrack'], moduleKey: 'network-package', collector: 'conntrackHealth' }),
  feat({ id: 111, subsystem: 'network-package', title: 'TCP retransmit monitor', complexity: 'medium', interfaces: ['snmp', 'ss'], moduleKey: 'network-package', collector: 'retransmitMonitor' }),
  feat({ id: 112, subsystem: 'network-package', title: 'Unified package inventory', complexity: 'low', interfaces: ['rpm/dpkg'], moduleKey: 'network-package', collector: 'unifiedPackageInventory' }),
  feat({ id: 113, subsystem: 'network-package', title: 'Orphaned package detector', complexity: 'medium', interfaces: ['package-manager'], moduleKey: 'network-package', collector: 'orphanedPackages' }),
  feat({ id: 114, subsystem: 'network-package', title: 'Snap confinement audit', complexity: 'medium', interfaces: ['snap'], moduleKey: 'network-package', collector: 'snapConfinement' }),
  feat({ id: 115, subsystem: 'network-package', title: 'Listening socket risk scan', complexity: 'medium', interfaces: ['ss'], moduleKey: 'network-package', collector: 'tcpStateBreakdown' }),
  feat({ id: 116, subsystem: 'network-package', title: 'UDP buffer exhaustion', complexity: 'low', interfaces: ['snmp'], moduleKey: 'network-package', collector: 'nicErrorCounters' }),
  feat({ id: 117, subsystem: 'network-package', title: 'TCP SYN backlog pressure', complexity: 'medium', interfaces: ['sysctl'], moduleKey: 'network-package', collector: 'tcpStateBreakdown' }),
  feat({ id: 118, subsystem: 'network-package', title: 'Reverse path filter state', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'network-package', collector: 'conntrackHealth' }),
  feat({ id: 119, subsystem: 'network-package', title: 'Flatpak runtime inventory', complexity: 'low', interfaces: ['flatpak'], moduleKey: 'network-package', collector: 'unifiedPackageInventory' }),
  feat({ id: 120, subsystem: 'network-package', title: 'Stale repo metadata', complexity: 'low', interfaces: ['dnf/apt'], moduleKey: 'network-package', collector: 'orphanedPackages' }),
  feat({ id: 121, subsystem: 'network-package', title: 'Kernel module vs package drift', complexity: 'medium', interfaces: ['kmod', 'rpm'], moduleKey: 'network-package', collector: 'unifiedPackageInventory' }),
  feat({ id: 122, subsystem: 'network-package', title: 'AppImage mount footprint', complexity: 'low', interfaces: ['mount'], moduleKey: 'network-package', collector: 'snapConfinement' }),
  feat({ id: 123, subsystem: 'network-package', title: 'Nftables ct timeout tuning', complexity: 'medium', interfaces: ['nft'], moduleKey: 'network-package', collector: 'conntrackHealth' }),
  feat({ id: 124, subsystem: 'network-package', title: 'TCP fast open state', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'network-package', collector: 'retransmitMonitor' }),
  feat({ id: 125, subsystem: 'network-package', title: 'Package conflict resolver hint', complexity: 'medium', interfaces: ['rpm -V'], moduleKey: 'network-package', collector: 'orphanedPackages' }),

  // 126–150 hardening / shell
  feat({ id: 126, subsystem: 'hardening-shell', title: 'Kernel hardening advisor', complexity: 'medium', interfaces: ['sysctl', 'config'], moduleKey: 'hardening-shell', collector: 'kernelHardeningAdvisor' }),
  feat({ id: 127, subsystem: 'hardening-shell', title: 'SUID/SGID audit', complexity: 'medium', interfaces: ['find'], moduleKey: 'hardening-shell', collector: 'suidSgidAudit' }),
  feat({ id: 128, subsystem: 'hardening-shell', title: 'World-writable scan', complexity: 'low', interfaces: ['find'], moduleKey: 'hardening-shell', collector: 'worldWritableScan' }),
  feat({ id: 129, subsystem: 'hardening-shell', title: 'PATH integrity audit', complexity: 'low', interfaces: ['env'], moduleKey: 'hardening-shell', collector: 'pathIntegrityAudit' }),
  feat({ id: 130, subsystem: 'hardening-shell', title: 'Environment secret leak scan', complexity: 'medium', interfaces: ['proc/environ'], moduleKey: 'hardening-shell', collector: 'envSecretLeakScan' }),
  feat({ id: 131, subsystem: 'hardening-shell', title: 'Shell history audit', complexity: 'low', interfaces: ['~/.bash_history'], moduleKey: 'hardening-shell', collector: 'shellHistoryAudit' }),
  feat({ id: 132, subsystem: 'hardening-shell', title: 'tmux session inventory', complexity: 'low', interfaces: ['tmux'], moduleKey: 'hardening-shell', collector: 'tmuxInventory' }),
  feat({ id: 133, subsystem: 'hardening-shell', title: 'XDG base dir compliance', complexity: 'low', interfaces: ['env', 'xdg'], moduleKey: 'hardening-shell', collector: 'xdgCompliance' }),
  feat({ id: 134, subsystem: 'hardening-shell', title: 'systemd user session map', complexity: 'low', interfaces: ['loginctl'], moduleKey: 'hardening-shell', collector: 'systemdUserSession' }),
  feat({ id: 135, subsystem: 'hardening-shell', title: 'WiFi regulatory domain', complexity: 'low', interfaces: ['iw reg'], moduleKey: 'hardening-shell', collector: 'wifiRegDomain' }),
  feat({ id: 136, subsystem: 'hardening-shell', title: 'rfkill switch state', complexity: 'low', interfaces: ['rfkill'], moduleKey: 'hardening-shell', collector: 'rfkillState' }),
  feat({ id: 137, subsystem: 'hardening-shell', title: 'KASLR / KPTI posture', complexity: 'low', interfaces: ['cpuinfo', 'cmdline'], moduleKey: 'hardening-shell', collector: 'kernelHardeningAdvisor' }),
  feat({ id: 138, subsystem: 'hardening-shell', title: 'Unprivileged BPF lockdown', complexity: 'medium', interfaces: ['sysctl'], moduleKey: 'hardening-shell', collector: 'kernelHardeningAdvisor' }),
  feat({ id: 139, subsystem: 'hardening-shell', title: 'Sticky bit directory audit', complexity: 'low', interfaces: ['find'], moduleKey: 'hardening-shell', collector: 'worldWritableScan' }),
  feat({ id: 140, subsystem: 'hardening-shell', title: 'LD_* hijack risk', complexity: 'medium', interfaces: ['env'], moduleKey: 'hardening-shell', collector: 'pathIntegrityAudit' }),
  feat({ id: 141, subsystem: 'hardening-shell', title: 'Shell rc injection scan', complexity: 'low', interfaces: ['dotfiles'], moduleKey: 'hardening-shell', collector: 'shellHistoryAudit' }),
  feat({ id: 142, subsystem: 'hardening-shell', title: 'SSH agent forwarding exposure', complexity: 'low', interfaces: ['env'], moduleKey: 'hardening-shell', collector: 'envSecretLeakScan' }),
  feat({ id: 143, subsystem: 'hardening-shell', title: 'Desktop portal exposure', complexity: 'low', interfaces: ['xdg-portal'], moduleKey: 'hardening-shell', collector: 'xdgCompliance' }),
  feat({ id: 144, subsystem: 'hardening-shell', title: 'Lingering user services', complexity: 'low', interfaces: ['loginctl'], moduleKey: 'hardening-shell', collector: 'systemdUserSession' }),
  feat({ id: 145, subsystem: 'hardening-shell', title: 'Bluetooth discoverability', complexity: 'low', interfaces: ['bluetoothctl'], moduleKey: 'hardening-shell', collector: 'rfkillState' }),
  feat({ id: 146, subsystem: 'hardening-shell', title: 'Core pattern injection risk', complexity: 'low', interfaces: ['sysctl'], moduleKey: 'hardening-shell', collector: 'kernelHardeningAdvisor' }),
  feat({ id: 147, subsystem: 'hardening-shell', title: 'Capabilities bounding set', complexity: 'medium', interfaces: ['proc/status'], moduleKey: 'hardening-shell', collector: 'suidSgidAudit' }),
  feat({ id: 148, subsystem: 'hardening-shell', title: 'Secure umask defaults', complexity: 'low', interfaces: ['pam', 'profile'], moduleKey: 'hardening-shell', collector: 'shellHistoryAudit' }),
  feat({ id: 149, subsystem: 'hardening-shell', title: 'Firejail/profile hint', complexity: 'medium', interfaces: ['firejail'], moduleKey: 'hardening-shell', collector: 'pathIntegrityAudit' }),
  feat({ id: 150, subsystem: 'hardening-shell', title: 'Kernel lockdown mode', complexity: 'medium', interfaces: ['/sys/kernel/security/lockdown'], moduleKey: 'hardening-shell', collector: 'kernelHardeningAdvisor' }),

  // 151–160 cross-subsystem
  feat({ id: 151, subsystem: 'cross-subsystem', title: 'System risk dashboard', complexity: 'high', interfaces: ['aggregate'], moduleKey: 'cross-subsystem', collector: 'systemRiskDashboard' }),
  feat({ id: 152, subsystem: 'cross-subsystem', title: 'Performance regression investigator', complexity: 'high', interfaces: ['history'], moduleKey: 'cross-subsystem', collector: 'performanceRegressionInvestigator' }),
  feat({ id: 153, subsystem: 'cross-subsystem', title: 'Workload classifier', complexity: 'medium', interfaces: ['proc', 'cgroup'], moduleKey: 'cross-subsystem', collector: 'workloadClassifier' }),
  feat({ id: 154, subsystem: 'cross-subsystem', title: 'Natural language explainer', complexity: 'medium', interfaces: ['nlp'], moduleKey: 'cross-subsystem', collector: 'naturalLanguageExplainer' }),
  feat({ id: 155, subsystem: 'cross-subsystem', title: 'Change impact predictor', complexity: 'medium', interfaces: ['impact-db'], moduleKey: 'cross-subsystem', collector: 'changeImpactPredictor' }),
  feat({ id: 156, subsystem: 'cross-subsystem', title: 'Hardware lifecycle advisor', complexity: 'medium', interfaces: ['smart', 'fwupd'], moduleKey: 'cross-subsystem', collector: 'hardwareLifecycleAdvisor' }),
  feat({ id: 157, subsystem: 'cross-subsystem', title: 'Container breakout scanner', complexity: 'high', interfaces: ['docker', 'proc'], moduleKey: 'cross-subsystem', collector: 'containerBreakoutScanner' }),
  feat({ id: 158, subsystem: 'cross-subsystem', title: 'Subsystem correlation graph', complexity: 'high', interfaces: ['aggregate'], moduleKey: 'cross-subsystem', collector: 'systemRiskDashboard' }),
  feat({ id: 159, subsystem: 'cross-subsystem', title: 'Remediation priority queue', complexity: 'medium', interfaces: ['aggregate'], moduleKey: 'cross-subsystem', collector: 'systemRiskDashboard' }),
  feat({ id: 160, subsystem: 'cross-subsystem', title: 'Executive health summary', complexity: 'low', interfaces: ['aggregate'], moduleKey: 'cross-subsystem', collector: 'naturalLanguageExplainer' }),
]);

export function getFeatureById(id: unknown) {
  const n = Number.parseInt(String(id ?? ''), 10);
  return LINUX_DEEP_FEATURES.find(f => f.id === n) ?? null;
}

export function listBySubsystem(subsystem: unknown) {
  const key = String(subsystem ?? '').trim();
  if (!key) return [...LINUX_DEEP_FEATURES];
  return LINUX_DEEP_FEATURES.filter(f => f.subsystem === key);
}

export function listByModule(moduleKey: unknown) {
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
