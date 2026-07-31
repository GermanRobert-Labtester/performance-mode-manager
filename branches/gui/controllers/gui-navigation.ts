// BLOAT-01: tab routing + action dispatch + panel refreshers (GuiNavigationRouter).
import { actionById } from '../../shared/ui/action-registry.js';
import { forEachSafe } from '../../shared/safe-iter.js';
import { sanitizeErrorMessage } from '../../shared/safe-error.js';
import { warn as logWarn } from '../log.js';
import { getMemorySnapshot } from '../../shared/perf/index.js';
import type { Throttled } from '../../shared/perf/async.js';
import type { RendererApi } from '../renderer-api.js';
import type { CommandPalette, HelpOverlay } from '../gui-command-palette.js';
import type { NotificationType, NotificationOptions } from '../notifications.js';

export interface NavigationHost {
  readonly api: RendererApi;
  readonly palette: CommandPalette;
  readonly help: HelpOverlay;
  readonly loadedTabs: Set<string>;
  currentAuthTab: string;
  readonly throttledRenderProcesses: Throttled<[]>;
  readonly throttledRenderServices: Throttled<[]>;
  showNotification(message: string, type?: NotificationType, options?: NotificationOptions): number;
  reloadData(): Promise<void>;
  undoLastAction(): Promise<void>;
  redoLastAction(): Promise<void>;
  exportSessionReport(): Promise<void>;
  optimizationMeasure(): Promise<void>;
  optimizationRecommend(): Promise<void>;
  optimizationPreview(): Promise<void>;
  optimizationApply(): Promise<void>;
  optimizationVerify(): Promise<void>;
  optimizationRollback(): Promise<void>;
  optimizationHistory(): Promise<void>;
  optimizationFullCycle(): Promise<void>;
  optimizationRegression(): Promise<void>;
  optimizationBisect(): Promise<void>;
  optimizationProviders(): Promise<void>;
  optimizationBootLab(): Promise<void>;
  benchmarkQuick(): Promise<void>;
  benchmarkFull(): Promise<void>;
  benchmarkVerify(): Promise<void>;
  benchmarkThermalSoak(): Promise<void>;
  benchmarkProfileAb(): Promise<void>;
  readonly safety: { rollbackOneClick(): unknown; refresh(): unknown };
  readonly automation: { refresh(): unknown };
  readonly monitor: { refresh(): unknown };
  readonly diagnostics: { refresh(): unknown };
  readonly timeline: { refreshEvents(): Promise<unknown>; render(): unknown };
  readonly power: { refresh(): unknown };
  readonly kernelParams: { refresh(): unknown };
  readonly dependencies: { refresh(): unknown };
  readonly intelligence: { refresh(): unknown };
  readonly governance: { refresh(): unknown };
  readonly amd: { refresh(): unknown };
  readonly firmware: { refresh(): unknown };
  readonly systemd: { refresh(): unknown };
  readonly advanced: { refresh(): unknown };
  readonly codex: { refresh(): unknown };
  readonly linuxDeep: { refresh(): unknown };
  readonly linuxV3: { refresh(): unknown };
  readonly linuxV4: { refresh(): unknown };
  readonly linuxV5: { refresh(): unknown };
  readonly linuxV6: { refresh(): unknown };
  readonly linuxV7: { refresh(): unknown };
  readonly health: { refresh(): unknown };
  readonly stability: { refresh(): unknown };
  readonly memory: { refresh(): unknown };
  readonly security: { refresh(): unknown };
  readonly psi: { refresh(): unknown };
}

export interface NavigationMethods {
  isTextEntry(element: EventTarget | null): boolean;
  onGlobalKeydown(event: KeyboardEvent): void;
  runAction(actionId: string): void;
  switchTab(tab: string, target: Element | null): void;
  refreshMonitor(): unknown;
  refreshDiagnostics(): unknown;
  refreshTimeline(): unknown;
  refreshPower(): unknown;
  refreshKernelParams(): unknown;
  refreshDependencies(): unknown;
  refreshIntelligence(): unknown;
  refreshGovernance(): unknown;
  refreshAmd(): unknown;
  refreshFirmware(): unknown;
  refreshSystemd(): unknown;
  refreshAdvanced(): unknown;
  refreshCodex(): unknown;
  refreshLinuxDeep(): unknown;
  refreshLinuxV3(): unknown;
  refreshLinuxV4(): unknown;
  refreshLinuxV5(): unknown;
  refreshLinuxV6(): unknown;
  refreshLinuxV7(): unknown;
  refreshHealth(): unknown;
  refreshStability(): unknown;
  refreshMemory(): unknown;
  refreshSecurity(): unknown;
  refreshPsi(): unknown;
  refreshSafety(): unknown;
  refreshAutomation(): unknown;
  getPerfSnapshot(): unknown;
}

export const navigationMixin: NavigationMethods & ThisType<NavigationHost & NavigationMethods> = {
  // Typing "?" into a search box must type a question mark, not open help. Only
  // Ctrl+K is claimed while the user is in a field, because Ctrl+K is not text.
  isTextEntry(element: EventTarget | null): boolean {
    if (!(element instanceof HTMLElement)) return false;
    if (element.isContentEditable) return true;
    return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT';
  },

  onGlobalKeydown(event: KeyboardEvent): void {
    if (event.altKey || event.metaKey) return;

    if (event.ctrlKey && event.code === 'KeyK') {
      event.preventDefault();
      this.palette.toggle();
      return;
    }
    if (event.ctrlKey) return;

    if (this.isTextEntry(event.target)) return;

    if (event.key === '?') {
      event.preventDefault();
      // Every GUI action is menu- or global-scoped; the TUI's list/monitor
      // scopes have no GUI equivalent, since its tables are not key-driven.
      this.help.toggle('menu');
      return;
    }
    if (event.key === 'Escape') {
      if (this.palette.open) this.palette.close();
      else if (this.help.open) this.help.close();
    }
  },
  // The registry says an action exists; this turns it into behaviour. Navigation
  // actions carry their target tab as data (guiTab), so adding a screen means
  // adding one registry entry — not a new branch here.
  runAction(actionId: string): void {
    const action = actionById(actionId);
    if (!action) return;

    if (action.guiTab) {
      const button = document.querySelector<HTMLElement>(`.tab-btn[data-tab="${action.guiTab}"]`);
      this.switchTab(action.guiTab, button);
      button?.focus();
      return;
    }

    const handlers: Readonly<Record<string, () => unknown>> = {
      'palette.open': () => this.palette.toggle(),
      'help.open': () => this.help.toggle('menu'),
      'data.refresh': () => this.reloadData(),
      'history.open': () => this.switchTab('governance', document.querySelector('.tab-btn[data-tab="governance"]')),
      'undo.last': () => this.undoLastAction(),
      'redo.last': () => this.redoLastAction(),
      'diff.open': () => this.switchTab('codex', document.querySelector('.tab-btn[data-tab="codex"]')),
      'profile.quickSwitch': () => this.switchTab('modes', document.querySelector('.tab-btn[data-tab="modes"]')),
      // L-01: wizard is TUI-only in the action registry; keep a safe no-op if invoked.
      'wizard.open': () => this.showNotification('First-run wizard is available in the TUI (menu → First-Run Wizard).', 'info'),
      'export.session': () => this.exportSessionReport(),
      'optimization.measure': () => this.optimizationMeasure(),
      'optimization.recommend': () => this.optimizationRecommend(),
      'optimization.preview': () => this.optimizationPreview(),
      'optimization.apply': () => this.optimizationApply(),
      'optimization.verify': () => this.optimizationVerify(),
      'optimization.rollback': () => this.optimizationRollback(),
      'optimization.history': () => this.optimizationHistory(),
      'optimization.fullCycle': () => this.optimizationFullCycle(),
      'optimization.regression': () => this.optimizationRegression(),
      'optimization.bisect': () => this.optimizationBisect(),
      'optimization.providers': () => this.optimizationProviders(),
      'optimization.bootLab': () => this.optimizationBootLab(),
      'benchmark.quick': () => this.benchmarkQuick(),
      'benchmark.full': () => this.benchmarkFull(),
      'benchmark.verify': () => this.benchmarkVerify(),
      'benchmark.thermalSoak': () => this.benchmarkThermalSoak(),
      'benchmark.profileAb': () => this.benchmarkProfileAb(),
      'safety.open': () => this.switchTab('safety', document.querySelector('.tab-btn[data-tab="safety"]')),
      'safety.rollback': () => this.safety.rollbackOneClick(),
      'safety.simulate': () => this.switchTab('safety', document.querySelector('.tab-btn[data-tab="safety"]')),
      'safety.journal': () => this.switchTab('safety', document.querySelector('.tab-btn[data-tab="safety"]')),
      'automation.open': () => this.switchTab('automation', document.querySelector('.tab-btn[data-tab="automation"]')),
      'automation.preview': () => this.switchTab('automation', document.querySelector('.tab-btn[data-tab="automation"]')),
      'glossary.open': () => this.help.toggle('menu'),
      'similarity.open': () => this.switchTab('codex', document.querySelector('.tab-btn[data-tab="codex"]')),
      'playbooks.open': () => this.switchTab('diagnostics', document.querySelector('.tab-btn[data-tab="diagnostics"]')),
    };
    const handler = handlers[actionId];
    if (handler) handler();
    else logWarn(`No GUI handler for action "${actionId}"`);
  },

  switchTab(tab: string, target: Element | null): void {
    this.currentAuthTab = tab;
    this.api.setAuthContextTab(tab).catch((error: unknown) => {
      logWarn('setAuthContextTab failed:', sanitizeErrorMessage(error));
    });

    forEachSafe(document.querySelectorAll<HTMLElement>('.tab-btn'), (b: HTMLElement) => {
      const active = b === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    }, { label: 'switchTab-buttons' });
    forEachSafe(document.querySelectorAll<HTMLElement>('.tab-content'), (tc: HTMLElement) => {
      const active = tc.id === tab;
      tc.classList.toggle('active', active);
      tc.hidden = !active;
    }, { label: 'switchTab-panels' });

    // Lazy-load non-critical tabs on first activation only. One dispatch table
    // instead of a chain of ifs: adding a tab is one entry, not a new branch.
    const firstVisit = !this.loadedTabs.has(tab);
    this.loadedTabs.add(tab);
    const refreshers: Readonly<Record<string, () => unknown>> = {
      monitor: () => this.refreshMonitor(),
      timeline: () => this.refreshTimeline(),
      diagnostics: () => this.refreshDiagnostics(),
      power: () => this.refreshPower(),
      'kernel-params': () => this.refreshKernelParams(),
      dependencies: () => this.refreshDependencies(),
      intelligence: () => this.refreshIntelligence(),
      governance: () => this.refreshGovernance(),
      amd: () => this.refreshAmd(),
      firmware: () => this.refreshFirmware(),
      systemd: () => this.refreshSystemd(),
      advanced: () => this.refreshAdvanced(),
      codex: () => this.refreshCodex(),
      'linux-deep': () => this.refreshLinuxDeep(),
      'linux-v3': () => this.refreshLinuxV3(),
      'linux-v4': () => this.refreshLinuxV4(),
      'linux-v5': () => this.refreshLinuxV5(),
      'linux-v6': () => this.refreshLinuxV6(),
      'linux-v7': () => this.refreshLinuxV7(),
      health: () => this.refreshHealth(),
      stability: () => this.refreshStability(),
      memory: () => this.refreshMemory(),
      security: () => this.refreshSecurity(),
      psi: () => this.refreshPsi(),
      safety: () => this.refreshSafety(),
      automation: () => this.refreshAutomation(),
      settings: () => Promise.resolve(),
      processes: () => {
        if (firstVisit) this.throttledRenderProcesses();
        return this.reloadData();
      },
      services: () => {
        if (firstVisit) this.throttledRenderServices();
        return this.reloadData();
      }
    };
    const refresh = refreshers[tab];
    if (refresh) {
      Promise.resolve(refresh()).catch(err => logWarn(`${tab} tab refresh failed:`, err));
    }
  },

  refreshMonitor() {
    return this.monitor.refresh();
  },

  refreshDiagnostics() {
    return this.diagnostics.refresh();
  },

  refreshTimeline() {
    return this.timeline.refreshEvents().then(() => this.timeline.render());
  },

  refreshPower() {
    return this.power.refresh();
  },

  refreshKernelParams() {
    return this.kernelParams.refresh();
  },

  refreshDependencies() {
    return this.dependencies.refresh();
  },

  refreshIntelligence() {
    return this.intelligence.refresh();
  },

  refreshGovernance() {
    return this.governance.refresh();
  },

  refreshAmd() {
    return this.amd.refresh();
  },

  refreshFirmware() {
    return this.firmware.refresh();
  },

  refreshSystemd() {
    return this.systemd.refresh();
  },

  refreshAdvanced() {
    return this.advanced.refresh();
  },

  refreshCodex() {
    return this.codex.refresh();
  },

  refreshLinuxDeep() {
    return this.linuxDeep.refresh();
  },

  refreshLinuxV3() {
    return this.linuxV3.refresh();
  },

  refreshLinuxV4() {
    return this.linuxV4.refresh();
  },

  refreshLinuxV5() {
    return this.linuxV5.refresh();
  },

  refreshLinuxV6() {
    return this.linuxV6.refresh();
  },

  refreshLinuxV7() {
    return this.linuxV7.refresh();
  },

  refreshHealth() {
    return this.health.refresh();
  },

  refreshStability() {
    return this.stability.refresh();
  },

  refreshMemory() {
    return this.memory.refresh();
  },

  refreshSecurity() {
    return this.security.refresh();
  },

  refreshPsi() {
    return this.psi.refresh();
  },

  refreshSafety() {
    return this.safety.refresh();
  },

  refreshAutomation() {
    return this.automation.refresh();
  },

  getPerfSnapshot() {
    return getMemorySnapshot();
  },
};

export type { NavigationMethods as GuiNavigationRouterMethods };
