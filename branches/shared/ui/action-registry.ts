// The single source of truth for every user-invokable action.
//
// Before this registry existed, the TUI's key map lived in three hand-maintained
// places at once — printMenu() drew the list, showHelp() described it, and
// handleMenuChoice() switched on it — so a new screen had to be added three
// times and any miss showed up as a menu entry that silently did nothing.
//
// The command palette, help overlay, hotkey hints and keybinding config are all
// projections of this one list:
//   palette  -> every action, fuzzy-filtered
//   help     -> actions for the current scope, grouped by category
//   hints    -> actions for the current scope, top N by priority
//   bindings -> user overrides applied on top of defaultKey
//
// Actions are DATA, not behaviour: no handler functions live here. Each frontend
// keeps its own `id -> handler` map. This mirrors diagnosis/finding.js, where
// `suggestedFix` is a descriptor and apply-fix.js is the only place that turns a
// descriptor into a call. Keeping handlers out means this module imports nothing,
// stays serializable, and can be unit-tested without Electron or a TTY.

/** Where an action can be invoked. 'global' actions are available in every scope. */
export const SCOPES = Object.freeze(['global', 'menu', 'monitor', 'list'] as const);

export type ActionScope = (typeof SCOPES)[number];

/** Which frontend implements an action. */
export const SURFACES = Object.freeze(['tui', 'gui'] as const);

export type ActionSurface = (typeof SURFACES)[number];

function isActionScope(value: unknown): value is ActionScope {
  return value === 'global' || value === 'menu' || value === 'monitor' || value === 'list';
}

function isActionSurface(value: unknown): value is ActionSurface {
  return value === 'tui' || value === 'gui';
}

export interface ActionDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly defaultKey?: string | null;
  readonly scope: ActionScope;
  readonly priority: number;
  readonly surfaces: readonly ActionSurface[];
  readonly guiTab?: string;
  readonly aliases?: readonly string[];
}

const define = <T extends ActionDefinition>(actions: readonly T[]): readonly Readonly<T>[] =>
  Object.freeze(
    actions.map(action =>
      Object.freeze({
        ...action,
        surfaces: Object.freeze([...action.surfaces]),
      }),
    ),
  );

export const ACTIONS: readonly Readonly<ActionDefinition>[] = define([
  // --- Global: available from any scope, on both surfaces ---------------------
  {
    id: 'palette.open',
    title: 'Command Palette',
    description: 'Search and run any action without memorising its key',
    category: 'Application',
    defaultKey: 'Ctrl+K',
    scope: 'global',
    priority: 95,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'help.open',
    title: 'Help',
    description: 'Show the keys and actions available in this view',
    category: 'Application',
    defaultKey: '?',
    scope: 'global',
    priority: 60,
    surfaces: ['tui', 'gui']
  },

  // --- Profiles ---------------------------------------------------------------
  // Keys 1-5 mirror PROFILE_ORDER's index, which is how handleMenuChoice already
  // resolves them; the registry documents them rather than redefining them.
  {
    id: 'profile.apply.1',
    title: 'Apply Profile 1',
    description: 'Apply the first performance profile',
    category: 'Profiles',
    defaultKey: '1',
    scope: 'menu',
    priority: 40,
    surfaces: ['tui']
  },
  {
    id: 'profile.apply.2',
    title: 'Apply Profile 2',
    description: 'Apply the second performance profile',
    category: 'Profiles',
    defaultKey: '2',
    scope: 'menu',
    priority: 39,
    surfaces: ['tui']
  },
  {
    id: 'profile.apply.3',
    title: 'Apply Profile 3',
    description: 'Apply the third performance profile',
    category: 'Profiles',
    defaultKey: '3',
    scope: 'menu',
    priority: 38,
    surfaces: ['tui']
  },
  {
    id: 'profile.apply.4',
    title: 'Apply Profile 4',
    description: 'Apply the fourth performance profile',
    category: 'Profiles',
    defaultKey: '4',
    scope: 'menu',
    priority: 37,
    surfaces: ['tui']
  },
  {
    id: 'profile.apply.5',
    title: 'Apply Profile 5',
    description: 'Apply the fifth performance profile',
    category: 'Profiles',
    defaultKey: '5',
    scope: 'menu',
    priority: 36,
    surfaces: ['tui']
  },

  // --- Navigation -------------------------------------------------------------
  {
    id: 'nav.customMode',
    title: 'Custom Mode',
    description: 'Pick individual services and processes to manage',
    category: 'Navigation',
    defaultKey: '6',
    scope: 'menu',
    priority: 30,
    surfaces: ['tui', 'gui'],
    guiTab: 'modes'
  },
  {
    id: 'nav.services',
    title: 'Services',
    description: 'View and manage system services',
    category: 'Navigation',
    defaultKey: '7',
    scope: 'menu',
    priority: 32,
    surfaces: ['tui', 'gui'],
    guiTab: 'services'
  },
  {
    id: 'nav.processes',
    title: 'Processes',
    description: 'View running processes and their resource use',
    category: 'Navigation',
    defaultKey: '8',
    scope: 'menu',
    priority: 31,
    surfaces: ['tui', 'gui'],
    guiTab: 'processes'
  },
  {
    id: 'nav.settings',
    title: 'Settings',
    description: 'Theme gallery, density, monitor defaults',
    category: 'Navigation',
    defaultKey: '9',
    scope: 'menu',
    priority: 20,
    surfaces: ['tui', 'gui'],
    guiTab: 'settings'
  },
  {
    id: 'monitor.open',
    title: 'System Monitor',
    description: 'Live temperatures, CPU, disk and network dashboard',
    category: 'Navigation',
    defaultKey: 'm',
    scope: 'menu',
    priority: 90,
    surfaces: ['tui', 'gui'],
    guiTab: 'monitor'
  },
  {
    id: 'nav.diagnostics',
    title: 'Diagnostics',
    description: 'Conflicts, configuration drift, thermal warnings',
    category: 'Navigation',
    defaultKey: 'g',
    scope: 'menu',
    priority: 80,
    surfaces: ['tui', 'gui'],
    guiTab: 'diagnostics'
  },
  {
    id: 'nav.timeline',
    title: 'Timeline',
    description: 'Correlate CPU/RAM/GPU/temp spikes with kernel log events',
    category: 'Navigation',
    scope: 'menu',
    priority: 79,
    surfaces: ['tui', 'gui'],
    guiTab: 'timeline'
  },
  {
    id: 'nav.power',
    title: 'Power',
    description: 'Estimated per-process CPU and GPU power draw',
    category: 'Navigation',
    defaultKey: 'p',
    scope: 'menu',
    priority: 34,
    surfaces: ['tui', 'gui'],
    guiTab: 'power'
  },
  {
    id: 'nav.intelligence',
    title: 'Intelligence',
    description: 'zram, PSI, boot diff, I/O schedulers',
    category: 'Navigation',
    defaultKey: 'i',
    scope: 'menu',
    priority: 33,
    surfaces: ['tui', 'gui'],
    guiTab: 'intelligence'
  },
  {
    id: 'nav.governance',
    title: 'Governance',
    description: 'Impact ranker, cgroups, Flatpak, audit and SELinux',
    category: 'Navigation',
    defaultKey: 'v',
    scope: 'menu',
    priority: 25,
    surfaces: ['tui', 'gui'],
    guiTab: 'governance'
  },
  {
    id: 'nav.amd',
    title: 'AMD',
    description: 'RyzenAdj, amdgpu, P-State, ROCm, AGESA',
    category: 'Navigation',
    defaultKey: 'y',
    scope: 'menu',
    priority: 24,
    surfaces: ['tui', 'gui'],
    guiTab: 'amd'
  },
  {
    id: 'nav.firmware',
    title: 'Firmware',
    description: 'fwupd and LVFS updates, policies, OEM, battery',
    category: 'Navigation',
    defaultKey: 'f',
    scope: 'menu',
    priority: 23,
    surfaces: ['tui', 'gui'],
    guiTab: 'firmware'
  },
  {
    id: 'nav.kernelParams',
    title: 'Kernel Parameters',
    description: 'Boot-time parameters via grubby — changes need a reboot',
    category: 'Navigation',
    defaultKey: 'k',
    scope: 'menu',
    priority: 22,
    surfaces: ['tui', 'gui'],
    guiTab: 'kernel-params'
  },
  {
    id: 'nav.dependencies',
    title: 'Dependencies',
    description: 'External tools this app uses, what is missing, and what it costs',
    category: 'Navigation',
    defaultKey: 's',
    scope: 'menu',
    priority: 15,
    surfaces: ['tui', 'gui'],
    guiTab: 'dependencies'
  },
  {
    id: 'nav.health',
    title: 'System Health',
    description: 'DNS cache, journal, USB, SMART, packages, dmesg',
    category: 'Navigation',
    defaultKey: 'h',
    scope: 'menu',
    priority: 29,
    surfaces: ['tui', 'gui'],
    guiTab: 'health'
  },
  {
    id: 'nav.stability',
    title: 'Stability',
    description: 'Watchdog, OOM, scheduler, priorities, C-states',
    category: 'Navigation',
    defaultKey: 'b',
    scope: 'menu',
    priority: 28,
    surfaces: ['tui', 'gui'],
    guiTab: 'stability'
  },
  {
    id: 'nav.memory',
    title: 'Memory Management',
    description: 'OOM dashboard, kill timeline, swappiness tuning',
    category: 'Navigation',
    defaultKey: 'W',
    scope: 'menu',
    priority: 27,
    surfaces: ['tui', 'gui'],
    guiTab: 'memory'
  },
  {
    id: 'nav.security',
    title: 'Security / MAC',
    description: 'SELinux and AppArmor denial wizard',
    category: 'Navigation',
    defaultKey: 'X',
    scope: 'menu',
    priority: 26,
    surfaces: ['tui', 'gui'],
    guiTab: 'security'
  },
  {
    id: 'nav.psi',
    title: 'PSI / Pressure',
    description: 'Stall metrics, cgroups, triggers, correlation',
    category: 'Navigation',
    defaultKey: 'j',
    scope: 'menu',
    priority: 27,
    surfaces: ['tui', 'gui'],
    guiTab: 'psi'
  },
  {
    id: 'nav.advanced',
    title: 'Advanced Tuning',
    description: 'THP, NUMA, realtime scheduling, I/O, TCP, modules',
    category: 'Navigation',
    defaultKey: 't',
    scope: 'menu',
    priority: 26,
    surfaces: ['tui', 'gui'],
    guiTab: 'advanced'
  },
  {
    id: 'nav.codex',
    title: 'Codex Diagnostics',
    description: 'Deep forensics: sensors, FD leaks, drift, crashes, PMU, plugins',
    category: 'Navigation',
    defaultKey: 'e',
    scope: 'menu',
    priority: 25,
    surfaces: ['tui', 'gui'],
    guiTab: 'codex'
  },
  {
    id: 'nav.linuxDeep',
    title: 'Linux Deep',
    description: '160-feature subsystem diagnostics: scheduling, PAM, SSH, quotas, QoS, NUMA, hardening',
    category: 'Navigation',
    defaultKey: 'L',
    scope: 'menu',
    priority: 24,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-deep'
  },
  {
    id: 'nav.linuxV3',
    title: 'Linux V3',
    description: '204-feature V3 brainstorm: architecture, containers, DNS, kernel modules, encryption, cross-subsystem',
    category: 'Navigation',
    defaultKey: 'V',
    scope: 'menu',
    priority: 23,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-v3'
  },
  {
    id: 'nav.linuxV4',
    title: 'Linux V4',
    description: '110-feature V4 brainstorm: Landlock, seccomp, immutable OS, PTP, TLS, networkd, storage fabrics, LSM, eBPF',
    category: 'Navigation',
    defaultKey: 'Z',
    scope: 'menu',
    priority: 22,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-v4'
  },
  {
    id: 'nav.linuxV5',
    title: 'Linux V5',
    description: '240 net-new features: LVM, netfs, D-Bus, keyrings, FIDO2, Bluetooth, USB, HID, camera, graphics, gaming, PCIe, RAS, crypto, Android',
    category: 'Navigation',
    defaultKey: 'Y',
    scope: 'menu',
    priority: 21,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-v5'
  },
  {
    id: 'nav.linuxV6',
    title: 'Linux V6',
    description: '200 desktop/peripheral features: USB, Thunderbolt, Bluetooth, libinput, tablets, webcam, sensors, udev, media, logind, portals, clipboard, MIME, notifications, a11y, FIDO2, secrets, controllers, search, kiosk',
    category: 'Navigation',
    defaultKey: 'O',
    scope: 'menu',
    priority: 22,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-v6'
  },
  {
    id: 'nav.linuxV7',
    title: 'Linux V7',
    description: '200 developer-tools features: strace, perf, eBPF, ftrace, systemd, journal, debuggers, cgroups, namespaces, security, sandbox, networking, storage, containers',
    category: 'Navigation',
    defaultKey: 'D',
    scope: 'menu',
    priority: 23,
    surfaces: ['tui', 'gui'],
    guiTab: 'linux-v7'
  },
  {
    id: 'nav.systemAdmin',
    title: 'System Administration',
    description: 'Packages, systemd security, boot and kernel operations',
    category: 'Navigation',
    defaultKey: 'u',
    scope: 'menu',
    priority: 21,
    surfaces: ['tui', 'gui'],
    guiTab: 'systemd'
  },
  {
    id: 'nav.info',
    title: 'Info',
    description: 'Application and system information',
    category: 'Navigation',
    defaultKey: null,
    scope: 'menu',
    priority: 5,
    surfaces: ['gui'],
    guiTab: 'info'
  },

  // --- Appearance and quick toggles -------------------------------------------
  {
    id: 'view.toggleDensity',
    title: 'Toggle Density',
    description: 'Switch between compact and detailed layout',
    category: 'Appearance',
    defaultKey: 'd',
    scope: 'menu',
    priority: 12,
    surfaces: ['tui']
  },
  {
    id: 'view.toggleLiveRedraw',
    title: 'Toggle Live Redraw',
    description: 'Continuously refresh the menu with live stats',
    category: 'Appearance',
    defaultKey: 'l',
    scope: 'menu',
    priority: 11,
    surfaces: ['tui']
  },
  {
    id: 'view.toggleScreenReader',
    title: 'Toggle Screen Reader Mode',
    description: 'Linear, no-color output for screen readers',
    category: 'Appearance',
    defaultKey: 'a',
    scope: 'menu',
    priority: 10,
    surfaces: ['tui']
  },

  // --- Application ------------------------------------------------------------
  {
    id: 'data.refresh',
    title: 'Refresh Data',
    description: 'Re-read system data now',
    category: 'Application',
    defaultKey: 'r',
    scope: 'menu',
    priority: 70,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'app.quit',
    title: 'Exit',
    description: 'Close the application',
    category: 'Application',
    defaultKey: 'q',
    scope: 'menu',
    priority: 50,
    surfaces: ['tui'],
    // '0' has always exited too; keep it working without letting two actions
    // fight over one slot.
    aliases: ['0']
  },

  // --- List / monitor scope ---------------------------------------------------
  // Yank is deliberately NOT global: 'y' already means AMD at the main menu, and
  // silently stealing an existing binding is a regression for muscle memory.
  {
    id: 'clipboard.yank',
    title: 'Yank to Clipboard',
    description: 'Copy the selected row to the clipboard, even over SSH',
    category: 'Data',
    defaultKey: 'y',
    scope: 'list',
    priority: 55,
    surfaces: ['tui']
  },
  {
    id: 'list.down',
    title: 'Move Down',
    description: 'Select the next row',
    category: 'Navigation',
    defaultKey: 'j',
    scope: 'list',
    priority: 45,
    surfaces: ['tui']
  },
  {
    id: 'list.up',
    title: 'Move Up',
    description: 'Select the previous row',
    category: 'Navigation',
    defaultKey: 'k',
    scope: 'list',
    priority: 44,
    surfaces: ['tui']
  },
  {
    id: 'list.top',
    title: 'Jump to Top',
    description: 'Select the first row',
    category: 'Navigation',
    defaultKey: 'g',
    scope: 'list',
    priority: 43,
    surfaces: ['tui']
  },
  {
    id: 'list.bottom',
    title: 'Jump to Bottom',
    description: 'Select the last row',
    category: 'Navigation',
    defaultKey: 'G',
    scope: 'list',
    priority: 42,
    surfaces: ['tui']
  },
  {
    id: 'list.search',
    title: 'Search',
    description: 'Filter the current list',
    category: 'Data',
    defaultKey: '/',
    scope: 'list',
    priority: 46,
    surfaces: ['tui']
  },
  {
    id: 'list.searchNext',
    title: 'Next Match',
    description: 'Jump to the next search result',
    category: 'Data',
    defaultKey: 'n',
    scope: 'list',
    priority: 41,
    surfaces: ['tui']
  },
  {
    id: 'list.searchPrev',
    title: 'Previous Match',
    description: 'Jump to the previous search result',
    category: 'Data',
    defaultKey: 'N',
    scope: 'list',
    priority: 40,
    surfaces: ['tui']
  },
  {
    id: 'list.back',
    title: 'Back',
    description: 'Leave this view',
    category: 'Navigation',
    defaultKey: 'q',
    scope: 'list',
    priority: 47,
    surfaces: ['tui']
  },

  // --- QOL / verification stack -----------------------------------------------
  {
    id: 'history.open',
    title: 'Action History',
    description: 'Scrollable action log with undo',
    category: 'Data',
    defaultKey: 'H',
    scope: 'global',
    priority: 55,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'undo.last',
    title: 'Undo Last Action',
    description: 'Revert the most recent reversible system change',
    category: 'Data',
    defaultKey: 'Ctrl+Z',
    scope: 'global',
    priority: 53,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'redo.last',
    title: 'Redo Last Undo',
    description: 'Re-apply the change that was just undone',
    category: 'Data',
    defaultKey: 'Ctrl+Shift+Z',
    scope: 'global',
    priority: 52,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'diff.open',
    title: 'Snapshot Diff',
    description: 'Compare two system snapshots across all dimensions',
    category: 'Data',
    defaultKey: 'Ctrl+D',
    scope: 'global',
    priority: 54,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'profile.quickSwitch',
    title: 'Quick Profile Switcher',
    description: 'Switch named optimisation bundles (Battery, Gaming, Audio, …)',
    category: 'Profiles',
    defaultKey: 'Ctrl+P',
    scope: 'global',
    priority: 58,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'wizard.open',
    title: 'First-Run Wizard',
    description: 'Hardware detection, workload classification, baseline capture',
    category: 'Application',
    defaultKey: null,
    scope: 'menu',
    priority: 20,
    // L-01 / U-02: GUI handler was a stub notification — keep wizard on TUI only
    // until a real first-run GUI flow exists.
    surfaces: ['tui']
  },
  {
    id: 'export.session',
    title: 'Export Session',
    description: 'Export session report as Markdown, JSON, or HTML',
    category: 'Data',
    defaultKey: null,
    scope: 'global',
    priority: 35,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.measure',
    title: 'Measure System',
    description: 'Capture baseline metrics and benchmark before optimising',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 88,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.recommend',
    title: 'Recommend Optimisations',
    description: 'Hardware-aware recommendations from diagnostics and workload',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 87,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.preview',
    title: 'Preview Plan',
    description: 'Dry-run commands, affected services, and rollback steps',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 86,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.apply',
    title: 'Apply Optimisation',
    description: 'Transactional apply with verification pipeline',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 85,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.verify',
    title: 'Verify Impact',
    description: 'Re-benchmark and score effectiveness after apply',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 84,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.rollback',
    title: 'Rollback Last Change',
    description: 'Undo the last verified optimisation attempt',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 83,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.history',
    title: 'Optimization History',
    description: 'Timeline of what changed, when, and verification badges',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 82,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.fullCycle',
    title: 'Run Full Optimisation Cycle',
    description: 'Measure through verify in one transactional flow',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 81,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.regression',
    title: 'Detect Performance Regression',
    description: 'Correlate package updates with benchmark regressions',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 80,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.bisect',
    title: 'Regression Bisect',
    description: 'Narrow reversible actions between good and bad timestamps',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 79,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.providers',
    title: 'List Optimisation Providers',
    description: 'Builtin and catalog hardware/distro optimisation modules',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 78,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'optimization.bootLab',
    title: 'Boot Performance Lab',
    description: 'Analyse systemd-analyze boot chain and service delays',
    category: 'Optimization Loop',
    defaultKey: null,
    scope: 'global',
    priority: 77,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'benchmark.quick',
    title: 'Quick Benchmark',
    description: 'CPU microbench, memory bandwidth, and stress-ng cross-check',
    category: 'Benchmarking',
    defaultKey: null,
    scope: 'global',
    priority: 76,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'benchmark.full',
    title: 'Full Benchmark Suite',
    description: 'Storage, network, compilation, launch, and thermal-soak tests',
    category: 'Benchmarking',
    defaultKey: null,
    scope: 'global',
    priority: 75,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'benchmark.verify',
    title: 'Verification Benchmark',
    description: 'Post-change benchmark with thermal soak and confidence scoring',
    category: 'Benchmarking',
    defaultKey: null,
    scope: 'global',
    priority: 74,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'benchmark.thermalSoak',
    title: 'Thermal Soak Test',
    description: 'Sustained load then re-measure to detect throttling',
    category: 'Benchmarking',
    defaultKey: null,
    scope: 'global',
    priority: 73,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'benchmark.profileAb',
    title: 'Profile A/B Benchmark',
    description: 'Alternate profiles across repeated runs to reduce noise',
    category: 'Benchmarking',
    defaultKey: null,
    scope: 'global',
    priority: 72,
    surfaces: ['tui', 'gui']
  },

  // --- Safety & Trust ---------------------------------------------------------
  {
    id: 'safety.open',
    title: 'Safety & Trust',
    description: 'Rollback, transactions, simulation, and audit journal',
    category: 'Safety',
    defaultKey: null,
    scope: 'global',
    priority: 88,
    guiTab: 'safety',
    surfaces: ['tui', 'gui']
  },
  {
    id: 'safety.rollback',
    title: 'One-Click Rollback',
    description: 'Restore the previous known-good configuration',
    category: 'Safety',
    defaultKey: null,
    scope: 'global',
    priority: 87,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'safety.simulate',
    title: 'Simulate Profile',
    description: 'Preview affected settings without applying changes',
    category: 'Safety',
    defaultKey: null,
    scope: 'global',
    priority: 86,
    guiTab: 'safety',
    surfaces: ['tui', 'gui']
  },
  {
    id: 'safety.journal',
    title: 'Audit Journal',
    description: 'Append-only history with integrity verification',
    category: 'Safety',
    defaultKey: null,
    scope: 'global',
    priority: 85,
    guiTab: 'safety',
    surfaces: ['tui', 'gui']
  },

  // --- Profiles & Automation --------------------------------------------------
  {
    id: 'automation.open',
    title: 'Profiles & Automation',
    description: 'Schedules, triggers, and condition-based profile switching',
    category: 'Automation',
    defaultKey: null,
    scope: 'global',
    priority: 84,
    guiTab: 'automation',
    surfaces: ['tui', 'gui']
  },
  {
    id: 'automation.preview',
    title: 'Simulate Automation',
    description: 'Dry-run which automation rules would fire now',
    category: 'Automation',
    defaultKey: null,
    scope: 'global',
    priority: 83,
    guiTab: 'automation',
    surfaces: ['tui', 'gui']
  },
  {
    id: 'glossary.open',
    title: 'Parameter Glossary',
    description: 'Inline docs for sysctl keys and kernel parameters',
    category: 'Help',
    defaultKey: null,
    scope: 'global',
    priority: 25,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'similarity.open',
    title: 'Hardware Similarity',
    description: 'Community optimisation confidence for your hardware',
    category: 'Data',
    defaultKey: null,
    scope: 'menu',
    priority: 22,
    surfaces: ['tui', 'gui']
  },
  {
    id: 'playbooks.open',
    title: 'Recovery Playbooks',
    description: 'Guided recovery steps for known failure scenarios',
    category: 'Help',
    defaultKey: null,
    scope: 'menu',
    priority: 21,
    surfaces: ['tui']
  }
]);

/** A defensive copy; the registry itself stays frozen. */
export function allActions(): Readonly<ActionDefinition>[] {
  return [...ACTIONS];
}

/** @returns {object | undefined} */
export function actionById(id: unknown): Readonly<ActionDefinition> | undefined {
  if (typeof id !== 'string') return undefined;
  return ACTIONS.find(action => action.id === id);
}

/** Every action a surface implements, in registry order. */
export function actionsForSurface(surface: unknown): Readonly<ActionDefinition>[] {
  if (!isActionSurface(surface)) return [];
  return ACTIONS.filter(action => action.surfaces.includes(surface));
}

/**
 * Actions reachable from `scope` on `surface`, including 'global' actions, which
 * are by definition reachable everywhere.
 */
export function actionsForScope(scope: unknown, surface: unknown): Readonly<ActionDefinition>[] {
  if (
    !isActionScope(scope) ||
    !isActionSurface(surface)
  ) {
    return [];
  }
  return ACTIONS.filter(action =>
    (action.scope === scope || action.scope === 'global')
    && action.surfaces.includes(surface)
  );
}

/**
 * The `limit` most relevant keys for a scope, highest priority first — this is
 * what the status bar shows. Actions without a key are skipped: a hint the user
 * cannot press is noise.
 */
export function hintsForScope(
  scope: unknown,
  surface: unknown,
  limit = 4,
): Readonly<ActionDefinition>[] {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  return actionsForScope(scope, surface)
    .filter(action => Boolean(action.defaultKey))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit);
}
