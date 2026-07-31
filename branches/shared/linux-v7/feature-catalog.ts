// Catalog of 200 Linux V7 developer-tools features (net-new — zero overlap with V1–V6 product surfaces).

const SUBSYSTEMS = Object.freeze([
  "proc-syscall",
  "perf-tooling",
  "ebpf-bcc",
  "kernel-tracing",
  "systemd-dev",
  "journal-coredump",
  "debuggers",
  "memory-alloc",
  "cgroups-dev",
  "namespaces",
  "security-controls",
  "sandboxing",
  "net-diag",
  "net-advanced",
  "storage-block",
  "lvm-crypt-dm",
  "fs-dev",
  "boot-kernel",
  "hw-dev",
  "containers-pkg"
] as const);

export type LinuxV7Subsystem = typeof SUBSYSTEMS[number];
export type FeatureComplexity = 'low' | 'medium' | 'high';

export interface LinuxV7FeatureMeta {
  readonly id: number;
  readonly subsystem: LinuxV7Subsystem;
  readonly title: string;
  readonly complexity: FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV7Subsystem;
  readonly collector: string;
}

type FeatArgs = {
  readonly id: number;
  readonly subsystem: LinuxV7Subsystem;
  readonly title: string;
  readonly complexity: FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV7Subsystem;
  readonly collector: string;
};

function feat({ id, subsystem, title, complexity, interfaces, moduleKey, collector }: FeatArgs): LinuxV7FeatureMeta {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200,
]));

export const LINUX_V7_FEATURES: readonly LinuxV7FeatureMeta[] = Object.freeze([
  feat({ id: 1, subsystem: "proc-syscall", title: "strace Explorer", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "strace-explorer" }),
  feat({ id: 2, subsystem: "proc-syscall", title: "ltrace Explorer", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "ltrace-explorer" }),
  feat({ id: 3, subsystem: "proc-syscall", title: "ptrace Session Manager", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "ptrace-session-manager" }),
  feat({ id: 4, subsystem: "proc-syscall", title: "procfs Process Inspector", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "procfs-process-inspector" }),
  feat({ id: 5, subsystem: "proc-syscall", title: "pidfd Process Controller", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "pidfd-process-controller" }),
  feat({ id: 6, subsystem: "proc-syscall", title: "pmap Memory Viewer", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "pmap-memory-viewer" }),
  feat({ id: 7, subsystem: "proc-syscall", title: "fuser Resource Finder", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "fuser-resource-finder" }),
  feat({ id: 8, subsystem: "proc-syscall", title: "lsof Integration", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "lsof-integration" }),
  feat({ id: 9, subsystem: "proc-syscall", title: "pstree Visualizer", complexity: "medium", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "pstree-visualizer" }),
  feat({ id: 10, subsystem: "proc-syscall", title: "taskset CPU Affinity Editor", complexity: "high", interfaces: ["strace","ltrace","ptrace","/proc","pidfd","pmap","fuser","lsof","pstree","taskset"], moduleKey: "proc-syscall", collector: "taskset-cpu-affinity-editor" }),
  feat({ id: 11, subsystem: "perf-tooling", title: "perf stat Dashboard", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-stat-dashboard" }),
  feat({ id: 12, subsystem: "perf-tooling", title: "perf record Launcher", complexity: "high", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-record-launcher" }),
  feat({ id: 13, subsystem: "perf-tooling", title: "perf report Viewer", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-report-viewer" }),
  feat({ id: 14, subsystem: "perf-tooling", title: "perf top Monitor", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-top-monitor" }),
  feat({ id: 15, subsystem: "perf-tooling", title: "perf sched Analyzer", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-sched-analyzer" }),
  feat({ id: 16, subsystem: "perf-tooling", title: "perf lock Analyzer", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-lock-analyzer" }),
  feat({ id: 17, subsystem: "perf-tooling", title: "perf mem Viewer", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-mem-viewer" }),
  feat({ id: 18, subsystem: "perf-tooling", title: "perf trace Frontend", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "perf-trace-frontend" }),
  feat({ id: 19, subsystem: "perf-tooling", title: "FlameGraph Generator", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "flamegraph-generator" }),
  feat({ id: 20, subsystem: "perf-tooling", title: "Hotspot Integration", complexity: "medium", interfaces: ["perf","FlameGraph","hotspot"], moduleKey: "perf-tooling", collector: "hotspot-integration" }),
  feat({ id: 21, subsystem: "ebpf-bcc", title: "bpftrace Script Runner", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpftrace-script-runner" }),
  feat({ id: 22, subsystem: "ebpf-bcc", title: "BCC Tool Catalog", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bcc-tool-catalog" }),
  feat({ id: 23, subsystem: "ebpf-bcc", title: "bpftool Program Viewer", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpftool-program-viewer" }),
  feat({ id: 24, subsystem: "ebpf-bcc", title: "BPF Map Explorer", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpf-map-explorer" }),
  feat({ id: 25, subsystem: "ebpf-bcc", title: "BPF Verifier Log Viewer", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpf-verifier-log-viewer" }),
  feat({ id: 26, subsystem: "ebpf-bcc", title: "BPF Attachment Map", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpf-attachment-map" }),
  feat({ id: 27, subsystem: "ebpf-bcc", title: "BPF Ring-Buffer Monitor", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "bpf-ring-buffer-monitor" }),
  feat({ id: 28, subsystem: "ebpf-bcc", title: "CO-RE Compatibility Checker", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "co-re-compatibility-checker" }),
  feat({ id: 29, subsystem: "ebpf-bcc", title: "BTF Type Browser", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "btf-type-browser" }),
  feat({ id: 30, subsystem: "ebpf-bcc", title: "libbpf Skeleton Generator", complexity: "medium", interfaces: ["bpftrace","bcc","bpftool","BTF","libbpf"], moduleKey: "ebpf-bcc", collector: "libbpf-skeleton-generator" }),
  feat({ id: 31, subsystem: "kernel-tracing", title: "tracefs Browser", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "tracefs-browser" }),
  feat({ id: 32, subsystem: "kernel-tracing", title: "ftrace Function Tracer", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "ftrace-function-tracer" }),
  feat({ id: 33, subsystem: "kernel-tracing", title: "Function-Graph Viewer", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "function-graph-viewer" }),
  feat({ id: 34, subsystem: "kernel-tracing", title: "Tracepoint Catalog", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "tracepoint-catalog" }),
  feat({ id: 35, subsystem: "kernel-tracing", title: "Kprobe Builder", complexity: "high", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "kprobe-builder" }),
  feat({ id: 36, subsystem: "kernel-tracing", title: "Kretprobe Builder", complexity: "high", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "kretprobe-builder" }),
  feat({ id: 37, subsystem: "kernel-tracing", title: "Uprobe Builder", complexity: "high", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "uprobe-builder" }),
  feat({ id: 38, subsystem: "kernel-tracing", title: "Uretprobe Builder", complexity: "high", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "uretprobe-builder" }),
  feat({ id: 39, subsystem: "kernel-tracing", title: "trace-cmd Controller", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "trace-cmd-controller" }),
  feat({ id: 40, subsystem: "kernel-tracing", title: "KernelShark Launcher", complexity: "medium", interfaces: ["tracefs","ftrace","trace-cmd","KernelShark"], moduleKey: "kernel-tracing", collector: "kernelshark-launcher" }),
  feat({ id: 41, subsystem: "systemd-dev", title: "systemctl Service Manager", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "systemctl-service-manager" }),
  feat({ id: 42, subsystem: "systemd-dev", title: "Unit Dependency Graph", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "unit-dependency-graph" }),
  feat({ id: 43, subsystem: "systemd-dev", title: "Unit File Builder", complexity: "high", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "unit-file-builder" }),
  feat({ id: 44, subsystem: "systemd-dev", title: "systemd-analyze Blame Viewer", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "systemd-analyze-blame-viewer" }),
  feat({ id: 45, subsystem: "systemd-dev", title: "Critical-Chain Viewer", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "critical-chain-viewer" }),
  feat({ id: 46, subsystem: "systemd-dev", title: "Unit Security Scorer", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "unit-security-scorer" }),
  feat({ id: 47, subsystem: "systemd-dev", title: "Transient Unit Launcher", complexity: "high", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "transient-unit-launcher" }),
  feat({ id: 48, subsystem: "systemd-dev", title: "User Unit Manager", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "user-unit-manager" }),
  feat({ id: 49, subsystem: "systemd-dev", title: "Unit Override Editor", complexity: "high", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "unit-override-editor" }),
  feat({ id: 50, subsystem: "systemd-dev", title: "Unit Verification Tool", complexity: "medium", interfaces: ["systemctl","systemd-analyze","systemd-run"], moduleKey: "systemd-dev", collector: "unit-verification-tool" }),
  feat({ id: 51, subsystem: "journal-coredump", title: "journalctl Query Builder", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "journalctl-query-builder" }),
  feat({ id: 52, subsystem: "journal-coredump", title: "Boot Log Comparator", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "boot-log-comparator" }),
  feat({ id: 53, subsystem: "journal-coredump", title: "Unit Log Timeline", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "unit-log-timeline" }),
  feat({ id: 54, subsystem: "journal-coredump", title: "Journal Field Explorer", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "journal-field-explorer" }),
  feat({ id: 55, subsystem: "journal-coredump", title: "Kernel Journal Filter", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "kernel-journal-filter" }),
  feat({ id: 56, subsystem: "journal-coredump", title: "Priority Heatmap", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "priority-heatmap" }),
  feat({ id: 57, subsystem: "journal-coredump", title: "coredumpctl Browser", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "coredumpctl-browser" }),
  feat({ id: 58, subsystem: "journal-coredump", title: "Core-Dump Exporter", complexity: "high", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "core-dump-exporter" }),
  feat({ id: 59, subsystem: "journal-coredump", title: "Core-Dump Debug Launcher", complexity: "high", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "core-dump-debug-launcher" }),
  feat({ id: 60, subsystem: "journal-coredump", title: "Journal Storage Auditor", complexity: "medium", interfaces: ["journalctl","coredumpctl"], moduleKey: "journal-coredump", collector: "journal-storage-auditor" }),
  feat({ id: 61, subsystem: "debuggers", title: "GDB Session Manager", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "gdb-session-manager" }),
  feat({ id: 62, subsystem: "debuggers", title: "GDB TUI Launcher", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "gdb-tui-launcher" }),
  feat({ id: 63, subsystem: "debuggers", title: "gdbserver Controller", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "gdbserver-controller" }),
  feat({ id: 64, subsystem: "debuggers", title: "rr Record-and-Replay", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "rr-record-and-replay" }),
  feat({ id: 65, subsystem: "debuggers", title: "Valgrind Memcheck Runner", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "valgrind-memcheck-runner" }),
  feat({ id: 66, subsystem: "debuggers", title: "Valgrind Callgrind Runner", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "valgrind-callgrind-runner" }),
  feat({ id: 67, subsystem: "debuggers", title: "Massif Memory Profiler", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "massif-memory-profiler" }),
  feat({ id: 68, subsystem: "debuggers", title: "Helgrind Race Detector", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "helgrind-race-detector" }),
  feat({ id: 69, subsystem: "debuggers", title: "DRD Thread Analyzer", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "drd-thread-analyzer" }),
  feat({ id: 70, subsystem: "debuggers", title: "Dwarf Symbol Inspector", complexity: "medium", interfaces: ["gdb","gdbserver","rr","valgrind","eu-readelf"], moduleKey: "debuggers", collector: "dwarf-symbol-inspector" }),
  feat({ id: 71, subsystem: "memory-alloc", title: "smem Dashboard", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "smem-dashboard" }),
  feat({ id: 72, subsystem: "memory-alloc", title: "vmstat Monitor", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "vmstat-monitor" }),
  feat({ id: 73, subsystem: "memory-alloc", title: "slabtop Viewer", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "slabtop-viewer" }),
  feat({ id: 74, subsystem: "memory-alloc", title: "numastat Inspector", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "numastat-inspector" }),
  feat({ id: 75, subsystem: "memory-alloc", title: "mempolicy Editor", complexity: "high", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "mempolicy-editor" }),
  feat({ id: 76, subsystem: "memory-alloc", title: "page-types Analyzer", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "page-types-analyzer" }),
  feat({ id: 77, subsystem: "memory-alloc", title: "pagemap Explorer", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "pagemap-explorer" }),
  feat({ id: 78, subsystem: "memory-alloc", title: "OOM Event Timeline", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "oom-event-timeline" }),
  feat({ id: 79, subsystem: "memory-alloc", title: "PSI Memory Pressure Viewer", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "psi-memory-pressure-viewer" }),
  feat({ id: 80, subsystem: "memory-alloc", title: "KSM Status Monitor", complexity: "medium", interfaces: ["smem","vmstat","slabtop","numastat","/proc/pressure","ksm"], moduleKey: "memory-alloc", collector: "ksm-status-monitor" }),
  feat({ id: 81, subsystem: "cgroups-dev", title: "cgroup v2 Tree Viewer", complexity: "medium", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "cgroup-v2-tree-viewer" }),
  feat({ id: 82, subsystem: "cgroups-dev", title: "CPU Limit Editor", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "cpu-limit-editor" }),
  feat({ id: 83, subsystem: "cgroups-dev", title: "Memory Limit Editor", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "memory-limit-editor" }),
  feat({ id: 84, subsystem: "cgroups-dev", title: "I/O Weight Manager", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "i-o-weight-manager" }),
  feat({ id: 85, subsystem: "cgroups-dev", title: "PIDs Limit Editor", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "pids-limit-editor" }),
  feat({ id: 86, subsystem: "cgroups-dev", title: "Resource Pressure Monitor", complexity: "medium", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "resource-pressure-monitor" }),
  feat({ id: 87, subsystem: "cgroups-dev", title: "Process-to-Cgroup Mapper", complexity: "medium", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "process-to-cgroup-mapper" }),
  feat({ id: 88, subsystem: "cgroups-dev", title: "Cgroup Migration Tool", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "cgroup-migration-tool" }),
  feat({ id: 89, subsystem: "cgroups-dev", title: "systemd Slice Editor", complexity: "high", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "systemd-slice-editor" }),
  feat({ id: 90, subsystem: "cgroups-dev", title: "Cgroup Event Recorder", complexity: "medium", interfaces: ["cgroup v2","systemd slices"], moduleKey: "cgroups-dev", collector: "cgroup-event-recorder" }),
  feat({ id: 91, subsystem: "namespaces", title: "Namespace Inventory", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "namespace-inventory" }),
  feat({ id: 92, subsystem: "namespaces", title: "lsns Visualizer", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "lsns-visualizer" }),
  feat({ id: 93, subsystem: "namespaces", title: "unshare Command Builder", complexity: "high", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "unshare-command-builder" }),
  feat({ id: 94, subsystem: "namespaces", title: "nsenter Session Launcher", complexity: "high", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "nsenter-session-launcher" }),
  feat({ id: 95, subsystem: "namespaces", title: "User Namespace Mapper", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "user-namespace-mapper" }),
  feat({ id: 96, subsystem: "namespaces", title: "Mount Namespace Diff", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "mount-namespace-diff" }),
  feat({ id: 97, subsystem: "namespaces", title: "Network Namespace Manager", complexity: "high", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "network-namespace-manager" }),
  feat({ id: 98, subsystem: "namespaces", title: "PID Namespace Tree", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "pid-namespace-tree" }),
  feat({ id: 99, subsystem: "namespaces", title: "Namespace Leak Detector", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "namespace-leak-detector" }),
  feat({ id: 100, subsystem: "namespaces", title: "Namespace Sandbox Template", complexity: "medium", interfaces: ["lsns","unshare","nsenter","/proc/*/ns"], moduleKey: "namespaces", collector: "namespace-sandbox-template" }),
  feat({ id: 101, subsystem: "security-controls", title: "Capability Inspector", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "capability-inspector" }),
  feat({ id: 102, subsystem: "security-controls", title: "setcap Manager", complexity: "high", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "setcap-manager" }),
  feat({ id: 103, subsystem: "security-controls", title: "Seccomp Profile Builder", complexity: "high", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "seccomp-profile-builder" }),
  feat({ id: 104, subsystem: "security-controls", title: "Seccomp Violation Monitor", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "seccomp-violation-monitor" }),
  feat({ id: 105, subsystem: "security-controls", title: "AppArmor Profile Editor", complexity: "high", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "apparmor-profile-editor" }),
  feat({ id: 106, subsystem: "security-controls", title: "SELinux Context Browser", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "selinux-context-browser" }),
  feat({ id: 107, subsystem: "security-controls", title: "auditd Event Viewer", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "auditd-event-viewer" }),
  feat({ id: 108, subsystem: "security-controls", title: "ausearch Query Builder", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "ausearch-query-builder" }),
  feat({ id: 109, subsystem: "security-controls", title: "aureport Dashboard", complexity: "medium", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "aureport-dashboard" }),
  feat({ id: 110, subsystem: "security-controls", title: "Landlock Ruleset Builder", complexity: "high", interfaces: ["capsh","getcap","seccomp","apparmor","SELinux","auditd","landlock"], moduleKey: "security-controls", collector: "landlock-ruleset-builder" }),
  feat({ id: 111, subsystem: "sandboxing", title: "Bubblewrap Profile Builder", complexity: "high", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "bubblewrap-profile-builder" }),
  feat({ id: 112, subsystem: "sandboxing", title: "Firejail Profile Manager", complexity: "high", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "firejail-profile-manager" }),
  feat({ id: 113, subsystem: "sandboxing", title: "systemd Sandbox Editor", complexity: "high", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "systemd-sandbox-editor" }),
  feat({ id: 114, subsystem: "sandboxing", title: "Flatpak Permission Inspector", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "flatpak-permission-inspector" }),
  feat({ id: 115, subsystem: "sandboxing", title: "Flatseal Launcher", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "flatseal-launcher" }),
  feat({ id: 116, subsystem: "sandboxing", title: "xdg-dbus-proxy Monitor", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "xdg-dbus-proxy-monitor" }),
  feat({ id: 117, subsystem: "sandboxing", title: "Minijail Profile Generator", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "minijail-profile-generator" }),
  feat({ id: 118, subsystem: "sandboxing", title: "chroot Environment Builder", complexity: "high", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "chroot-environment-builder" }),
  feat({ id: 119, subsystem: "sandboxing", title: "pivot_root Sandbox Tester", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "pivot-root-sandbox-tester" }),
  feat({ id: 120, subsystem: "sandboxing", title: "Sandbox Escape Audit", complexity: "medium", interfaces: ["bwrap","firejail","flatpak","minijail","chroot"], moduleKey: "sandboxing", collector: "sandbox-escape-audit" }),
  feat({ id: 121, subsystem: "net-diag", title: "iproute2 Frontend", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "iproute2-frontend" }),
  feat({ id: 122, subsystem: "net-diag", title: "ss Socket Explorer", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "ss-socket-explorer" }),
  feat({ id: 123, subsystem: "net-diag", title: "nstat Counter Dashboard", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "nstat-counter-dashboard" }),
  feat({ id: 124, subsystem: "net-diag", title: "tc Traffic-Control Builder", complexity: "high", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "tc-traffic-control-builder" }),
  feat({ id: 125, subsystem: "net-diag", title: "Network Namespace Lab", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "network-namespace-lab" }),
  feat({ id: 126, subsystem: "net-diag", title: "ethtool Inspector", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "ethtool-inspector" }),
  feat({ id: 127, subsystem: "net-diag", title: "nftables Rule Builder", complexity: "high", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "nftables-rule-builder" }),
  feat({ id: 128, subsystem: "net-diag", title: "conntrack Table Viewer", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "conntrack-table-viewer" }),
  feat({ id: 129, subsystem: "net-diag", title: "tcpdump Capture Builder", complexity: "high", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "tcpdump-capture-builder" }),
  feat({ id: 130, subsystem: "net-diag", title: "Wireshark Session Launcher", complexity: "medium", interfaces: ["ip","ss","nstat","tc","ethtool","nft","conntrack","tcpdump"], moduleKey: "net-diag", collector: "wireshark-session-launcher" }),
  feat({ id: 131, subsystem: "net-advanced", title: "XDP Program Manager", complexity: "high", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "xdp-program-manager" }),
  feat({ id: 132, subsystem: "net-advanced", title: "bpftool net Viewer", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "bpftool-net-viewer" }),
  feat({ id: 133, subsystem: "net-advanced", title: "Bridge Topology Viewer", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "bridge-topology-viewer" }),
  feat({ id: 134, subsystem: "net-advanced", title: "Veth Pair Builder", complexity: "high", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "veth-pair-builder" }),
  feat({ id: 135, subsystem: "net-advanced", title: "TUN/TAP Device Manager", complexity: "high", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "tun-tap-device-manager" }),
  feat({ id: 136, subsystem: "net-advanced", title: "WireGuard Status Panel", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "wireguard-status-panel" }),
  feat({ id: 137, subsystem: "net-advanced", title: "MPTCP Diagnostics", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "mptcp-diagnostics" }),
  feat({ id: 138, subsystem: "net-advanced", title: "Netlink Message Inspector", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "netlink-message-inspector" }),
  feat({ id: 139, subsystem: "net-advanced", title: "Dropwatch Integration", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "dropwatch-integration" }),
  feat({ id: 140, subsystem: "net-advanced", title: "XDP Tracepoint Analyzer", complexity: "medium", interfaces: ["XDP","bpftool","bridge","wireguard","mptcp","dropwatch"], moduleKey: "net-advanced", collector: "xdp-tracepoint-analyzer" }),
  feat({ id: 141, subsystem: "storage-block", title: "lsblk Topology Viewer", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "lsblk-topology-viewer" }),
  feat({ id: 142, subsystem: "storage-block", title: "blkid Metadata Inspector", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "blkid-metadata-inspector" }),
  feat({ id: 143, subsystem: "storage-block", title: "blockdev Parameter Editor", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "blockdev-parameter-editor" }),
  feat({ id: 144, subsystem: "storage-block", title: "iostat Storage Dashboard", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "iostat-storage-dashboard" }),
  feat({ id: 145, subsystem: "storage-block", title: "blktrace Capture Tool", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "blktrace-capture-tool" }),
  feat({ id: 146, subsystem: "storage-block", title: "blkparse Timeline Viewer", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "blkparse-timeline-viewer" }),
  feat({ id: 147, subsystem: "storage-block", title: "fio Workload Builder", complexity: "high", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "fio-workload-builder" }),
  feat({ id: 148, subsystem: "storage-block", title: "Device-Mapper Tree Viewer", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "device-mapper-tree-viewer" }),
  feat({ id: 149, subsystem: "storage-block", title: "dmsetup Frontend", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "dmsetup-frontend" }),
  feat({ id: 150, subsystem: "storage-block", title: "Multipath Status Monitor", complexity: "medium", interfaces: ["lsblk","blkid","iostat","blktrace","fio","dmsetup","multipath"], moduleKey: "storage-block", collector: "multipath-status-monitor" }),
  feat({ id: 151, subsystem: "lvm-crypt-dm", title: "LVM Volume Designer", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "lvm-volume-designer" }),
  feat({ id: 152, subsystem: "lvm-crypt-dm", title: "LVM Snapshot Manager", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "lvm-snapshot-manager" }),
  feat({ id: 153, subsystem: "lvm-crypt-dm", title: "Thin-Pool Monitor", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "thin-pool-monitor" }),
  feat({ id: 154, subsystem: "lvm-crypt-dm", title: "dm-crypt Inspector", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "dm-crypt-inspector" }),
  feat({ id: 155, subsystem: "lvm-crypt-dm", title: "cryptsetup Workflow Builder", complexity: "high", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "cryptsetup-workflow-builder" }),
  feat({ id: 156, subsystem: "lvm-crypt-dm", title: "LUKS Metadata Viewer", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "luks-metadata-viewer" }),
  feat({ id: 157, subsystem: "lvm-crypt-dm", title: "Clevis Enrollment Manager", complexity: "high", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "clevis-enrollment-manager" }),
  feat({ id: 158, subsystem: "lvm-crypt-dm", title: "VDO Statistics Viewer", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "vdo-statistics-viewer" }),
  feat({ id: 159, subsystem: "lvm-crypt-dm", title: "dm-integrity Monitor", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "dm-integrity-monitor" }),
  feat({ id: 160, subsystem: "lvm-crypt-dm", title: "Device-Mapper Dependency Graph", complexity: "medium", interfaces: ["lvm","cryptsetup","clevis","vdo","dmsetup"], moduleKey: "lvm-crypt-dm", collector: "device-mapper-dependency-graph" }),
  feat({ id: 161, subsystem: "fs-dev", title: "findmnt Mount Explorer", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "findmnt-mount-explorer" }),
  feat({ id: 162, subsystem: "fs-dev", title: "mountinfo Parser", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "mountinfo-parser" }),
  feat({ id: 163, subsystem: "fs-dev", title: "inotify Event Monitor", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "inotify-event-monitor" }),
  feat({ id: 164, subsystem: "fs-dev", title: "fanotify Permission Monitor", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "fanotify-permission-monitor" }),
  feat({ id: 165, subsystem: "fs-dev", title: "xattr Explorer", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "xattr-explorer" }),
  feat({ id: 166, subsystem: "fs-dev", title: "ACL Editor", complexity: "high", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "acl-editor" }),
  feat({ id: 167, subsystem: "fs-dev", title: "Btrfs Subvolume Manager", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "btrfs-subvolume-manager" }),
  feat({ id: 168, subsystem: "fs-dev", title: "Btrfs Scrub Dashboard", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "btrfs-scrub-dashboard" }),
  feat({ id: 169, subsystem: "fs-dev", title: "XFS Repair Workflow", complexity: "high", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "xfs-repair-workflow" }),
  feat({ id: 170, subsystem: "fs-dev", title: "Ext4 Metadata Inspector", complexity: "medium", interfaces: ["findmnt","inotify","fanotify","getfattr","setfacl","btrfs","xfs","debugfs"], moduleKey: "fs-dev", collector: "ext4-metadata-inspector" }),
  feat({ id: 171, subsystem: "boot-kernel", title: "dmesg Timeline Viewer", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "dmesg-timeline-viewer" }),
  feat({ id: 172, subsystem: "boot-kernel", title: "Kernel Command-Line Editor", complexity: "high", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "kernel-command-line-editor" }),
  feat({ id: 173, subsystem: "boot-kernel", title: "sysctl Explorer", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "sysctl-explorer" }),
  feat({ id: 174, subsystem: "boot-kernel", title: "Kernel Config Diff", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "kernel-config-diff" }),
  feat({ id: 175, subsystem: "boot-kernel", title: "Module Parameter Editor", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "module-parameter-editor" }),
  feat({ id: 176, subsystem: "boot-kernel", title: "lsmod Dependency Viewer", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "lsmod-dependency-viewer" }),
  feat({ id: 177, subsystem: "boot-kernel", title: "modinfo Browser", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "modinfo-browser" }),
  feat({ id: 178, subsystem: "boot-kernel", title: "modprobe Configuration Editor", complexity: "high", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "modprobe-configuration-editor" }),
  feat({ id: 179, subsystem: "boot-kernel", title: "initramfs Content Inspector", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "initramfs-content-inspector" }),
  feat({ id: 180, subsystem: "boot-kernel", title: "Bootchart Generator", complexity: "medium", interfaces: ["dmesg","sysctl","/proc/config.gz","lsmod","modinfo","dracut"], moduleKey: "boot-kernel", collector: "bootchart-generator" }),
  feat({ id: 181, subsystem: "hw-dev", title: "udevadm Event Monitor", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "udevadm-event-monitor" }),
  feat({ id: 182, subsystem: "hw-dev", title: "Udev Rule Generator", complexity: "high", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "udev-rule-generator" }),
  feat({ id: 183, subsystem: "hw-dev", title: "sysfs Device Browser", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "sysfs-device-browser" }),
  feat({ id: 184, subsystem: "hw-dev", title: "PCI Device Inspector", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "pci-device-inspector" }),
  feat({ id: 185, subsystem: "hw-dev", title: "USB Descriptor Viewer", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "usb-descriptor-viewer" }),
  feat({ id: 186, subsystem: "hw-dev", title: "Input Event Tester", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "input-event-tester" }),
  feat({ id: 187, subsystem: "hw-dev", title: "libinput Debug Viewer", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "libinput-debug-viewer" }),
  feat({ id: 188, subsystem: "hw-dev", title: "HID Report Descriptor Parser", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "hid-report-descriptor-parser" }),
  feat({ id: 189, subsystem: "hw-dev", title: "I²C Bus Explorer", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "i-c-bus-explorer" }),
  feat({ id: 190, subsystem: "hw-dev", title: "GPIO Line Inspector", complexity: "medium", interfaces: ["udevadm","sysfs","lspci","lsusb","evtest","libinput","i2c","gpiod"], moduleKey: "hw-dev", collector: "gpio-line-inspector" }),
  feat({ id: 191, subsystem: "containers-pkg", title: "Podman Integration", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "podman-integration" }),
  feat({ id: 192, subsystem: "containers-pkg", title: "Buildah Image Builder", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "buildah-image-builder" }),
  feat({ id: 193, subsystem: "containers-pkg", title: "Skopeo Registry Inspector", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "skopeo-registry-inspector" }),
  feat({ id: 194, subsystem: "containers-pkg", title: "crun Runtime Monitor", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "crun-runtime-monitor" }),
  feat({ id: 195, subsystem: "containers-pkg", title: "LXC Container Manager", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "lxc-container-manager" }),
  feat({ id: 196, subsystem: "containers-pkg", title: "systemd-nspawn Frontend", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "systemd-nspawn-frontend" }),
  feat({ id: 197, subsystem: "containers-pkg", title: "Flatpak Manifest Builder", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "flatpak-manifest-builder" }),
  feat({ id: 198, subsystem: "containers-pkg", title: "AppImage Inspector", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "appimage-inspector" }),
  feat({ id: 199, subsystem: "containers-pkg", title: "Snap Confinement Viewer", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "snap-confinement-viewer" }),
  feat({ id: 200, subsystem: "containers-pkg", title: "Distrobox Environment Manager", complexity: "medium", interfaces: ["podman","buildah","skopeo","crun","lxc","systemd-nspawn","flatpak","snap","distrobox"], moduleKey: "containers-pkg", collector: "distrobox-environment-manager" }),
]);

export function getFeatureById(id: unknown): LinuxV7FeatureMeta | null {
  return LINUX_V7_FEATURES.find(f => f.id === Number(id)) ?? null;
}

export function listBySubsystem(subsystem: unknown): LinuxV7FeatureMeta[] {
  return LINUX_V7_FEATURES.filter(f => f.subsystem === subsystem);
}

export function countImplemented() {
  const total = LINUX_V7_FEATURES.length;
  const implemented = LINUX_V7_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };
export default LINUX_V7_FEATURES;
