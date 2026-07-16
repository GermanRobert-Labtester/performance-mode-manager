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
export const SCOPES = Object.freeze(['global', 'menu', 'monitor', 'list']);

/** Which frontend implements an action. */
export const SURFACES = Object.freeze(['tui', 'gui']);

const define = actions => Object.freeze(actions.map(action => Object.freeze({
  ...action,
  surfaces: Object.freeze(action.surfaces)
})));

export const ACTIONS = define([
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
  }
]);

/** @returns {object[]} A defensive copy; the registry itself stays frozen. */
export function allActions() {
  return [...ACTIONS];
}

/** @returns {object | undefined} */
export function actionById(id) {
  if (typeof id !== 'string') return undefined;
  return ACTIONS.find(action => action.id === id);
}

/** Every action a surface implements, in registry order. */
export function actionsForSurface(surface) {
  if (!SURFACES.includes(surface)) return [];
  return ACTIONS.filter(action => action.surfaces.includes(surface));
}

/**
 * Actions reachable from `scope` on `surface`, including 'global' actions, which
 * are by definition reachable everywhere.
 */
export function actionsForScope(scope, surface) {
  if (!SCOPES.includes(scope) || !SURFACES.includes(surface)) return [];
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
export function hintsForScope(scope, surface, limit = 4) {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  return actionsForScope(scope, surface)
    .filter(action => Boolean(action.defaultKey))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit);
}
