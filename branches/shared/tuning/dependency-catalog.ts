// The catalogue of external tools this app uses, and what degrades without each.
//
// Every service in branches/shared/ probes for its tools with commandAvailable()
// and quietly degrades when one is missing. That is the right runtime behaviour
// — the app must run on a minimal system — but it used to be invisible: the
// Dependencies screen only knew about ksshaskpass, so a user with no lm_sensors
// saw empty temperature readings and had no way to learn why.
//
// This catalogue is the answer to "what is missing, what does it cost me, and
// how do I get it". A test asserts that every binary the code probes for has an
// entry here, so a new tool cannot be added without saying what it is for.
//
// Data only — no execution. dependency-service.js turns an entry into an install.
//
// availability:
//   'base'       — part of systemd/coreutils/the distro itself. Listed for
//                  diagnostics; never offered for install, because if systemctl
//                  is genuinely missing the app is not running to say so.
//   'repo'       — in Fedora and/or Debian proper. Installable in one click.
//   'thirdparty' — needs COPR/PPA/vendor repo, or is proprietary. Listed with a
//                  setupHint, never offered for one-click install: an install
//                  guaranteed to fail just teaches users the button is broken.
//
// relevantFor: restricts an entry to distros where it means anything. A Fedora
// user is not "missing" apt-get, and AppArmor is Debian's answer to SELinux —
// reporting either as absent is noise that trains users to ignore the screen.


export type DependencyCategory =
  | 'Core' | 'Thermal & Sensors' | 'Storage' | 'Power' | 'AMD' | 'NVIDIA'
  | 'Firmware' | 'Network' | 'Benchmarking' | 'Profiling' | 'System';

export type DependencyAvailability = 'base' | 'repo' | 'thirdparty';
export type PackageManager = 'dnf' | 'apt';

export interface DependencyPackages {
  readonly dnf?: string;
  readonly apt?: string;
}

export interface DependencyEntry {
  readonly id: string;
  readonly binary: string;
  readonly label: string;
  readonly category: DependencyCategory;
  readonly availability: DependencyAvailability;
  readonly impact: string;
  readonly packages?: DependencyPackages;
  readonly relevantFor?: readonly PackageManager[];
  readonly setupHint?: string;
}

export const CATEGORIES: readonly DependencyCategory[] = Object.freeze([
  'Core', 'Thermal & Sensors', 'Storage', 'Power', 'AMD', 'NVIDIA',
  'Firmware', 'Network', 'Benchmarking', 'Profiling', 'System'
]);

export const AVAILABILITY: readonly DependencyAvailability[] = Object.freeze(['base', 'repo', 'thirdparty']);

export const PACKAGE_MANAGERS: readonly PackageManager[] = Object.freeze(['dnf', 'apt']);

const define = (entries: DependencyEntry[]): readonly DependencyEntry[] => Object.freeze(entries.map(entry => Object.freeze({
  ...entry,
  packages: entry.packages ? Object.freeze({ ...entry.packages }) : undefined,
  relevantFor: entry.relevantFor ? Object.freeze([...entry.relevantFor]) : undefined
})));

export const DEPENDENCY_CATALOG: readonly DependencyEntry[] = define([
  // --- Core ------------------------------------------------------------------
  {
    id: 'ksshaskpass',
    binary: 'ksshaskpass',
    label: 'ksshaskpass',
    category: 'Core',
    availability: 'repo',
    packages: { dnf: 'ksshaskpass', apt: 'ksshaskpass' },
    impact: 'Graphical password prompt for the Sensitive Action flow. Without it that flow falls back to pkexec, which works but cannot skip the final gate\'s prompt.'
  },
  {
    id: 'pciutils',
    binary: 'lspci',
    label: 'lspci (pciutils)',
    category: 'Core',
    availability: 'repo',
    packages: { dnf: 'pciutils', apt: 'pciutils' },
    impact: 'Detects your GPU, PCIe link width and hardware topology. Without it, GPU identification and PCIe link reporting are unavailable.'
  },
  {
    id: 'usbutils',
    binary: 'lsusb',
    label: 'lsusb (usbutils)',
    category: 'Core',
    availability: 'repo',
    packages: { dnf: 'usbutils', apt: 'usbutils' },
    impact: 'Lists USB devices for the USB autosuspend audit. Without it, USB power findings are skipped.'
  },
  {
    id: 'systemd',
    binary: 'systemctl',
    label: 'systemctl (systemd)',
    category: 'Core',
    availability: 'base',
    impact: 'Service management underpins profiles, boot analysis and nearly every tuning action. This is the one tool the app cannot work without.'
  },
  {
    id: 'journalctl',
    binary: 'journalctl',
    label: 'journalctl (systemd)',
    category: 'Core',
    availability: 'base',
    impact: 'Reads the system journal for diagnostics, boot regressions and SELinux denial rates.'
  },
  {
    id: 'systemd-analyze',
    binary: 'systemd-analyze',
    label: 'systemd-analyze (systemd)',
    category: 'Core',
    availability: 'base',
    impact: 'Boot timing, blame and critical-chain analysis. Without it the boot optimisation view is empty.'
  },
  {
    id: 'localectl',
    binary: 'localectl',
    label: 'localectl (systemd)',
    category: 'Core',
    availability: 'base',
    impact: 'Reads locale configuration for the desktop session audit.'
  },
  {
    id: 'timedatectl',
    binary: 'timedatectl',
    label: 'timedatectl (systemd)',
    category: 'Core',
    availability: 'base',
    impact: 'Reads time synchronisation state for the system health report.'
  },
  {
    id: 'resolvectl',
    binary: 'resolvectl',
    label: 'resolvectl (systemd-resolved)',
    category: 'Network',
    availability: 'base',
    impact: 'Reads DNS cache statistics. Without it, DNS latency findings and cache flushing are unavailable.'
  },
  {
    id: 'procps',
    binary: 'ps',
    label: 'ps (procps)',
    category: 'Core',
    availability: 'base',
    impact: 'Process enumeration for the process list, power attribution and governance ranking.'
  },
  {
    id: 'dbus',
    binary: 'dbus-send',
    label: 'dbus-send (dbus)',
    category: 'Core',
    availability: 'base',
    impact: 'Talks to the desktop session for KDE integration and notifications.'
  },
  {
    id: 'util-linux',
    binary: 'zramctl',
    label: 'zramctl (util-linux)',
    category: 'System',
    availability: 'base',
    impact: 'Reads and configures zram compressed swap. Without it, zram analytics and sizing are unavailable.'
  },
  {
    id: 'coreutils-ls',
    binary: 'ls',
    label: 'ls (coreutils)',
    category: 'Core',
    availability: 'base',
    impact: 'Directory listing used when enumerating sysfs and proc entries.'
  },
  {
    id: 'iputils',
    binary: 'ping',
    label: 'ping (iputils)',
    category: 'Network',
    availability: 'repo',
    packages: { dnf: 'iputils', apt: 'iputils-ping' },
    impact: 'Measures network latency for the DNS and connectivity checks.'
  },

  // --- Package management ----------------------------------------------------
  {
    id: 'dnf',
    binary: 'dnf',
    label: 'dnf',
    category: 'System',
    availability: 'base',
    relevantFor: ['dnf'],
    impact: 'Fedora package manager. Drives package upgrade analysis and dependency installation on Fedora.'
  },
  {
    id: 'apt',
    binary: 'apt-get',
    label: 'apt-get',
    category: 'System',
    availability: 'base',
    relevantFor: ['apt'],
    impact: 'Debian package manager. Drives package upgrade analysis and dependency installation on Debian.'
  },
  {
    id: 'rpm',
    binary: 'rpm',
    label: 'rpm',
    category: 'System',
    availability: 'base',
    relevantFor: ['dnf'],
    impact: 'Queries installed RPM packages for the package audit on Fedora.'
  },
  {
    id: 'flatpak',
    binary: 'flatpak',
    label: 'flatpak',
    category: 'System',
    availability: 'repo',
    packages: { dnf: 'flatpak', apt: 'flatpak' },
    impact: 'Enumerates Flatpak apps and runtimes for the governance audit. Without it, Flatpak findings are skipped.'
  },
  {
    id: 'docker',
    binary: 'docker',
    label: 'Docker',
    category: 'System',
    availability: 'repo',
    packages: { dnf: 'docker-cli', apt: 'docker.io' },
    impact: 'Lists running containers and resource usage for Docker-aware governance. Without it, container pause suggestions are skipped.'
  },

  // --- Thermal & sensors -----------------------------------------------------
  {
    id: 'lm-sensors',
    binary: 'sensors',
    label: 'sensors (lm_sensors)',
    category: 'Thermal & Sensors',
    availability: 'repo',
    packages: { dnf: 'lm_sensors', apt: 'lm-sensors' },
    impact: 'Reads CPU, chipset and fan sensors. Without it, temperature and fan readings fall back to sysfs only, and some boards report nothing at all.'
  },

  // --- Storage ---------------------------------------------------------------
  {
    id: 'smartmontools',
    binary: 'smartctl',
    label: 'smartctl (smartmontools)',
    category: 'Storage',
    availability: 'repo',
    packages: { dnf: 'smartmontools', apt: 'smartmontools' },
    impact: 'Reads SMART health and predicts drive failure. Without it, the app cannot warn you before a disk dies.'
  },
  {
    id: 'nvme-cli',
    binary: 'nvme',
    label: 'nvme (nvme-cli)',
    category: 'Storage',
    availability: 'repo',
    packages: { dnf: 'nvme-cli', apt: 'nvme-cli' },
    impact: 'Reads NVMe health, wear levelling and thermal throttling state. Without it, NVMe-specific diagnostics are unavailable.'
  },
  {
    id: 'e2fsprogs',
    binary: 'filefrag',
    label: 'filefrag (e2fsprogs)',
    category: 'Storage',
    availability: 'repo',
    packages: { dnf: 'e2fsprogs', apt: 'e2fsprogs' },
    impact: 'Measures file fragmentation for the storage report.'
  },

  // --- Power -----------------------------------------------------------------
  {
    id: 'powertop',
    binary: 'powertop',
    label: 'powertop',
    category: 'Power',
    availability: 'repo',
    packages: { dnf: 'powertop', apt: 'powertop' },
    impact: 'Measures per-device power draw and suggests autosuspend tunables. Without it, power attribution falls back to estimates.'
  },
  {
    id: 'cpulimit',
    binary: 'cpulimit',
    label: 'cpulimit',
    category: 'Power',
    availability: 'repo',
    packages: { dnf: 'cpulimit', apt: 'cpulimit' },
    impact: 'Caps a runaway process\'s CPU share. Without it, that governance action is unavailable.'
  },
  {
    id: 'ionice',
    binary: 'ionice',
    label: 'ionice (util-linux)',
    category: 'Power',
    availability: 'base',
    impact: 'Sets process I/O scheduling class/priority for desktop stability and PSI remediation. Without it, ionice apply and I/O priority audits are unavailable.'
  },

  // --- AMD -------------------------------------------------------------------
  {
    id: 'ryzenadj',
    binary: 'ryzenadj',
    label: 'RyzenAdj',
    category: 'AMD',
    availability: 'thirdparty',
    setupHint: 'Not in Fedora or Debian proper. Fedora: enable a COPR (e.g. sylvainhenry/ryzenadj). Debian: build from github.com/FlyGoat/RyzenAdj.',
    impact: 'Sets AMD APU power limits (STAPM/fast/slow). Without it, the RyzenAdj profiles and TDP tuning are unavailable.'
  },
  {
    id: 'amdctl',
    binary: 'amdctl',
    label: 'amdctl',
    category: 'AMD',
    availability: 'thirdparty',
    setupHint: 'Build from github.com/kevinlekiller/amdctl. Not packaged by either distro.',
    impact: 'Reads and sets AMD P-State voltage/frequency pairs. Without it, undervolting inspection is unavailable.'
  },
  {
    id: 'amdgpu-top',
    binary: 'amdgpu_top',
    label: 'amdgpu_top',
    category: 'AMD',
    availability: 'thirdparty',
    setupHint: 'Fedora: COPR (atim/amdgpu_top). Debian: download a .deb from github.com/Umio-Yasuno/amdgpu_top.',
    impact: 'Detailed AMD GPU utilisation and VRAM breakdown. Without it, GPU metrics fall back to sysfs.'
  },
  {
    id: 'rocm-smi',
    binary: 'rocm-smi',
    label: 'rocm-smi',
    category: 'AMD',
    availability: 'repo',
    packages: { dnf: 'rocm-smi', apt: 'rocm-smi-lib' },
    impact: 'Reads AMD GPU power, clocks and temperature, and sets power limits. Without it, GPU power capping is unavailable.'
  },
  {
    id: 'amd-smi',
    binary: 'amd-smi',
    label: 'amd-smi',
    category: 'AMD',
    availability: 'thirdparty',
    setupHint: 'Ships with recent ROCm releases; install ROCm from repo.radeon.com.',
    impact: 'Newer AMD GPU management interface, replacing rocm-smi on current ROCm.'
  },
  {
    id: 'radeontop',
    binary: 'radeontop',
    label: 'radeontop',
    category: 'AMD',
    availability: 'repo',
    packages: { dnf: 'radeontop', apt: 'radeontop' },
    impact: 'Live AMD GPU utilisation sampling. Without it, GPU busy percentage may be unavailable on older cards.'
  },
  {
    id: 'agesafetch',
    binary: 'agesafetch',
    label: 'agesafetch',
    category: 'AMD',
    availability: 'thirdparty',
    setupHint: 'Build from github.com/mrkline/agesafetch. Not packaged.',
    impact: 'Reads the AGESA firmware version. Without it, AGESA reporting is unavailable.'
  },

  // --- NVIDIA ----------------------------------------------------------------
  {
    id: 'nvidia-smi',
    binary: 'nvidia-smi',
    label: 'nvidia-smi',
    category: 'NVIDIA',
    availability: 'thirdparty',
    setupHint: 'Ships with the proprietary NVIDIA driver. Fedora: akmod-nvidia from RPM Fusion. Debian: nvidia-driver from non-free.',
    impact: 'Reads NVIDIA GPU utilisation, power and temperature. Without it, NVIDIA GPUs report no metrics.'
  },

  // --- Firmware --------------------------------------------------------------
  {
    id: 'fwupd',
    binary: 'fwupdmgr',
    label: 'fwupdmgr (fwupd)',
    category: 'Firmware',
    availability: 'repo',
    packages: { dnf: 'fwupd', apt: 'fwupd' },
    impact: 'Checks and applies firmware updates via LVFS. Without it, the entire Firmware view is unavailable.'
  },
  {
    id: 'dracut',
    binary: 'dracut',
    label: 'dracut',
    category: 'Firmware',
    availability: 'repo',
    packages: { dnf: 'dracut', apt: 'dracut' },
    impact: 'Rebuilds the initramfs after kernel or module changes. Without it, initramfs tuning is unavailable.'
  },
  {
    id: 'lsinitrd',
    binary: 'lsinitrd',
    label: 'lsinitrd (dracut)',
    category: 'Firmware',
    availability: 'repo',
    packages: { dnf: 'dracut', apt: 'dracut-core' },
    impact: 'Inspects initramfs contents for the boot optimisation audit.'
  },
  {
    id: 'kdump',
    binary: 'kdumpctl',
    label: 'kdumpctl',
    category: 'System',
    availability: 'repo',
    packages: { dnf: 'kexec-tools', apt: 'kdump-tools' },
    impact: 'Manages crash dump capture. Without it, kdump findings (which reserve significant RAM) are not surfaced.'
  },
  {
    id: 'kpatch',
    binary: 'kpatch',
    label: 'kpatch',
    category: 'System',
    availability: 'repo',
    packages: { dnf: 'kpatch', apt: 'kpatch' },
    impact: 'Live kernel patching status. Without it, live-patch reporting is unavailable.'
  },
  {
    id: 'kpatchctl',
    binary: 'kpatchctl',
    label: 'kpatchctl',
    category: 'System',
    availability: 'thirdparty',
    setupHint: 'Ships with some vendor kernels only; not in Fedora or Debian proper.',
    impact: 'Alternative live kernel patching control interface.'
  },

  // --- Network ---------------------------------------------------------------
  {
    id: 'iw',
    binary: 'iw',
    label: 'iw',
    category: 'Network',
    availability: 'repo',
    packages: { dnf: 'iw', apt: 'iw' },
    impact: 'Reads and sets Wi-Fi power saving. Without it, Wi-Fi power tuning is unavailable.'
  },
  {
    id: 'ethtool',
    binary: 'ethtool',
    label: 'ethtool',
    category: 'Network',
    availability: 'repo',
    packages: { dnf: 'ethtool', apt: 'ethtool' },
    impact: 'Reads and sets NIC offloads and Wake-on-LAN. Without it, wired network tuning is unavailable.'
  },
  {
    id: 'iperf3',
    binary: 'iperf3',
    label: 'iperf3',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'iperf3', apt: 'iperf3' },
    impact: 'Measures network throughput for the benchmark harness. Optional — only the network benchmark needs it.'
  },

  // --- Benchmarking ----------------------------------------------------------
  {
    id: 'stress-ng',
    binary: 'stress-ng',
    label: 'stress-ng',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'stress-ng', apt: 'stress-ng' },
    impact: 'Drives the built-in load benchmark and before/after comparisons. Without it, benchmarking is unavailable.'
  },
  {
    id: 'fio',
    binary: 'fio',
    label: 'fio',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'fio', apt: 'fio' },
    impact: 'Runs the storage read/write benchmark. Without it that benchmark reports unavailable and disk throughput is never measured.'
  },
  {
    id: 'make',
    binary: 'make',
    label: 'make',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'make', apt: 'make' },
    impact: 'Drives the compilation benchmark alongside gcc. If either is missing the compilation benchmark is skipped entirely.'
  },
  {
    id: 'gcc',
    binary: 'gcc',
    label: 'gcc',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'gcc', apt: 'gcc' },
    impact: 'Compiles the scratch project the compilation benchmark times. If either it or make is missing that benchmark is skipped entirely.'
  },
  {
    id: 'phoronix',
    binary: 'phoronix-test-suite',
    label: 'Phoronix Test Suite',
    category: 'Benchmarking',
    availability: 'repo',
    packages: { dnf: 'phoronix-test-suite', apt: 'phoronix-test-suite' },
    impact: 'Optional external benchmark suite. Only needed if you run Phoronix comparisons.'
  },
  {
    id: 'geekbench',
    binary: 'geekbench',
    label: 'Geekbench',
    category: 'Benchmarking',
    availability: 'thirdparty',
    setupHint: 'Proprietary. Download from geekbench.com; not packaged by either distro.',
    impact: 'Optional external benchmark. Only needed if you compare Geekbench scores.'
  },
  {
    id: 'geekbench6',
    binary: 'geekbench6',
    label: 'Geekbench 6',
    category: 'Benchmarking',
    availability: 'thirdparty',
    setupHint: 'Proprietary. Download from geekbench.com; not packaged by either distro.',
    impact: 'Optional external benchmark. Only needed if you compare Geekbench 6 scores.'
  },

  // --- Profiling -------------------------------------------------------------
  {
    id: 'perf',
    binary: 'perf',
    label: 'perf',
    category: 'Profiling',
    availability: 'repo',
    packages: { dnf: 'perf', apt: 'linux-perf' },
    impact: 'CPU profiling and hardware counter sampling. Without it, deep profiling findings are skipped.'
  },
  {
    id: 'bpftrace',
    binary: 'bpftrace',
    label: 'bpftrace',
    category: 'Profiling',
    availability: 'repo',
    packages: { dnf: 'bpftrace', apt: 'bpftrace' },
    impact: 'eBPF tracing for latency analysis. Without it, advanced tracing is unavailable.'
  },
  {
    id: 'bcc-tools',
    binary: 'bcc-tools',
    label: 'bcc-tools',
    category: 'Profiling',
    availability: 'repo',
    packages: { dnf: 'bcc-tools', apt: 'bpfcc-tools' },
    impact: 'eBPF toolkit used for I/O and scheduler latency tracing.'
  },
  {
    id: 'python3-bcc',
    binary: 'python3-bcc',
    label: 'python3-bcc',
    category: 'Profiling',
    availability: 'repo',
    packages: { dnf: 'python3-bcc', apt: 'python3-bpfcc' },
    impact: 'Python bindings for bcc, required by several bcc-based tracing scripts.'
  },
  {
    id: 'numactl',
    binary: 'numactl',
    label: 'numactl',
    category: 'Profiling',
    availability: 'repo',
    packages: { dnf: 'numactl', apt: 'numactl' },
    impact: 'Reads and sets NUMA memory policy. Without it, NUMA tuning is unavailable (single-socket systems rarely need it).'
  },

  // --- System ----------------------------------------------------------------
  {
    id: 'apparmor',
    binary: 'aa-status',
    label: 'aa-status (AppArmor)',
    category: 'System',
    availability: 'repo',
    relevantFor: ['apt'],
    packages: { apt: 'apparmor' },
    impact: 'Reports AppArmor confinement overhead on Debian. Fedora uses SELinux instead, so this is not needed there.'
  }
]);

export function dependencyById(id: unknown): DependencyEntry | undefined {
  if (typeof id !== 'string') return undefined;
  return DEPENDENCY_CATALOG.find(dep => dep.id === id);
}

export function dependencyForBinary(binary: unknown): DependencyEntry | undefined {
  if (typeof binary !== 'string') return undefined;
  return DEPENDENCY_CATALOG.find(dep => dep.binary === binary);
}

/** Entries the app may offer to install. Excludes base and third-party tools. */
export function installableDependencies(): DependencyEntry[] {
  return DEPENDENCY_CATALOG.filter(dep => dep.availability === 'repo');
}

/**
 * The package name for a dependency under a given manager.
 * @returns {string | null} null when the tool is not packaged for that manager —
 *   AppArmor on Fedora, for instance, where SELinux is used instead.
 */
export function packageFor(dependency: DependencyEntry | null | undefined, manager: unknown): string | null {
  if (!dependency || typeof manager !== 'string' || !(PACKAGE_MANAGERS as readonly string[]).includes(manager)) return null;
  const pkgManager = manager as PackageManager;
  return dependency.packages?.[pkgManager] ?? null;
}

/**
 * Does this dependency mean anything on a system using `manager`?
 *
 * An entry without `relevantFor` applies everywhere. When the manager is unknown
 * the answer is yes — hiding a real dependency because detection failed is worse
 * than showing one that turns out not to apply.
 */
export function isRelevantFor(dependency: DependencyEntry | null | undefined, manager: unknown): boolean {
  if (!dependency) return false;
  if (!dependency.relevantFor || !manager) return true;
  return typeof manager === 'string' && (dependency.relevantFor as readonly string[]).includes(manager);
}

/** @returns {Record<string, object[]>} category -> entries, in CATEGORIES order. */
export function dependenciesByCategory(): Record<string, DependencyEntry[]> {
  const groups: Record<string, DependencyEntry[]> = {};
  for (const category of CATEGORIES) {
    const entries = DEPENDENCY_CATALOG.filter(dep => dep.category === category);
    if (entries.length > 0) groups[category] = entries;
  }
  return groups;
}
