// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { DEFAULT_PROCESS_VIEW, PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { AppearanceManager } from './appearance.js';
import { MonitorView } from './gui-monitor.js';
import { DiagnosticsView } from './gui-diagnostics.js';
import { TimelineView } from './gui-timeline.js';
import { PowerView } from './gui-power.js';
import { SensitiveActionFlow, type SensitiveActionResult } from './gui-sensitive-action.js';
import { KernelParamsView } from './gui-kernel-params.js';
import { DependenciesView } from './gui-dependencies.js';
import { IntelligenceView } from './gui-intelligence.js';
import { GovernanceView } from './gui-governance.js';
import { AmdView } from './gui-amd.js';
import { FirmwareView } from './gui-firmware.js';
import { SystemdView } from './gui-systemd.js';
import { AdvancedView } from './gui-advanced.js';
import { CodexView } from './gui-codex.js';
import { LinuxDeepView } from './gui-linux-deep.js';
import { LinuxV3View } from './gui-linux-v3.js';
import { LinuxV4View } from './gui-linux-v4.js';
import { LinuxV5View } from './gui-linux-v5.js';
import { LinuxV6View } from './gui-linux-v6.js';
import { LinuxV7View } from './gui-linux-v7.js';
import { HealthView } from './gui-health.js';
import { StabilityView } from './gui-stability.js';
import { MemoryView } from './gui-memory.js';
import { SecurityView } from './gui-security.js';
import { PsiView } from './gui-psi.js';
import { escapeHtml, updateHtml, themedConfirm } from './gui-dom.js';
import { warn as logWarn, error as logError } from './log.js';
import { i18n, t } from './i18n.js';
import { NotificationManager, type NotificationOptions, type NotificationType } from './notifications.js';
import { AppState } from './app-state.js';
import { recovery } from '../shared/error-recovery.js';
import { storageGet, storageParse } from './storage.js';
import { CommandPalette, HelpOverlay } from './gui-command-palette.js';
import { ACTIONS } from '../shared/ui/action-registry.js';
import { resolveBindings } from '../shared/ui/keybindings.js';
import { forEachSafe, mapSafe } from '../shared/safe-iter.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { debounce, throttle } from '../shared/perf/index.js';
import type { Debounced, Throttled } from '../shared/perf/async.js';
import { buildComparisonReport, type ComparisonReport } from '../shared/reporting/comparison-service.js';
import { requireRendererApi, type RendererApi } from './renderer-api.js';
import {
  asRecord,
  finiteNumber,
  parseActionResult,
  parseProcesses,
  parseServices,
  parseSystemStats,
  stringList,
  textValue,
  type RendererProcess,
  type RendererService,
  type RendererState,
  type SystemStats,
} from './renderer-contracts.js';
import type { ProcessViewId } from '../shared/process-views.js';
import type { CustomModeMethods } from './mixins/customMode.js';
import type { ProcessesMixinMethods } from './mixins/processes.js';
import type { ServicesMixinMethods } from './mixins/services.js';
import type { OptimizationFix } from './gui-optimization-loop.js';
import { bootstrapRendererViews } from './gui-renderer-views.js';
import { mountRendererUi } from './gui-renderer-mount.js';
import { runInitialLoad } from './gui-renderer-load.js';
import { applyProfile as applyProfileFn } from './gui-renderer-profile.js';
import {
  applyImportedConfig as applyImportedConfigFn,
  configSnapshot as configSnapshotFn,
  exportConfiguration as exportConfigurationFn,
  importConfiguration as importConfigurationFn,
} from './gui-renderer-config.js';
import {
  applyDiagnosisFix as applyDiagnosisFixFn,
  exportSessionReport as exportSessionReportFn,
  redoLastAction as redoLastActionFn,
  renderComparison as renderComparisonFn,
  undoLastAction as undoLastActionFn,
} from './gui-renderer-actions.js';
import {
  isStaleReload as isStaleReloadFn,
  loadActiveProfile as loadActiveProfileFn,
  performReloadData as performReloadDataFn,
  reloadData as reloadDataFn,
  setActiveProfile as setActiveProfileFn,
} from './gui-renderer-reload.js';
import {
  destroyRenderer as destroyRendererFn,
  finishAction as finishActionFn,
  formatErrors as formatErrorsFn,
  safeRender as safeRenderFn,
  setInitialLoading as setInitialLoadingFn,
  setupGlobalErrorHandling as setupGlobalErrorHandlingFn,
  startAction as startActionFn,
} from './gui-renderer-lifecycle.js';

const SEARCH_DEBOUNCE_MS = 150;
const PROCESS_VIEW_KEY = 'processView';
const KEYBINDINGS_KEY = 'keybindings';
const RENDER_THROTTLE_MS = 100;
// STATS_POLL_INTERVAL_MS lives in controllers/gui-polling.ts (BLOAT-01)

// Keep the legacy UI_STRINGS API as a compatibility boundary while its values
// come from the active catalogue. Existing and future renderers can use this
// object without bypassing runtime language switching.

function loadProcessView(): ProcessViewId {
  const saved = storageGet(PROCESS_VIEW_KEY, null);
  return parseProcessView(saved) ?? DEFAULT_PROCESS_VIEW;
}

function parseProcessView(value: unknown): ProcessViewId | null {
  return PROCESS_VIEW_IDS.find((candidate) => candidate === value) ?? null;
}

// Mirrors the TUI's ~/.config/performance-mode-manager/keybindings.json, but the
// renderer is sandboxed with no filesystem access, so overrides live in
// localStorage. Malformed content is ignored — resolveBindings then simply
// returns the defaults, and the app stays usable.
function loadUserKeybindings(): unknown {
  return storageParse(KEYBINDINGS_KEY, null);
}

import { servicesMixin } from './mixins/services.js';
import { processesMixin } from './mixins/processes.js';
import { customModeMixin } from './mixins/customMode.js';
import { optimizationActionsMixin } from './mixins/optimization-actions.js';
import type { OptimizationActionsMethods } from './mixins/optimization-actions.js';
import { navigationMixin } from './controllers/gui-navigation.js';
import type { NavigationMethods } from './controllers/gui-navigation.js';
import { modalMixin } from './controllers/gui-modals.js';
import type { ModalMethods } from './controllers/gui-modals.js';
import { GuiPollingCoordinator } from './controllers/gui-polling.js';
import { OptimizationLoopUI } from './gui-optimization-loop.js';
import { BenchmarkLabUI } from './gui-benchmark-lab.js';
import { SafetyView } from './gui-safety.js';
import { AutomationView } from './gui-automation.js';
import { setupEventListeners as setupEventListenersFn } from './controllers/gui-event-listeners.js';
import { setupScrollPolish as setupScrollPolishFn } from './controllers/gui-scroll-polish.js';
import {
  applyDeveloperSettingsSnapshot as applyDeveloperSettingsSnapshotFn,
  bindDeveloperSettingsControls as bindDeveloperSettingsControlsFn,
} from './controllers/gui-developer-settings.js';
import {
  applyDeveloperModeUi as applyDeveloperModeUiFn,
  setupSettingsSubTabs as setupSettingsSubTabsFn,
} from './gui-renderer-dev-ui.js';
import {
  positionTooltipSmart as positionTooltipSmartFn,
  setupSmartTooltips as setupSmartTooltipsFn,
} from './gui-renderer-tooltips.js';

interface SudoPreset {
  readonly id: string;
  readonly ms: number;
  readonly label: string;
  readonly color: string;
  readonly note?: string;
  readonly disabled?: boolean;
}

class GUIRenderer {
  // The implementations are installed on the prototype after the class body.
  // `declare` records that runtime contract without emitting class fields or
  // changing the legacy Object.assign initialization order.
  declare toggleCustomMode: CustomModeMethods['toggleCustomMode'];
  declare renderCustomModePicker: CustomModeMethods['renderCustomModePicker'];
  declare attachCustomListeners: CustomModeMethods['attachCustomListeners'];
  declare applyCustomConfig: CustomModeMethods['applyCustomConfig'];
  declare renderProcesses: ProcessesMixinMethods['renderProcesses'];
  declare renderServices: ServicesMixinMethods['renderServices'];
  declare toggleService: ServicesMixinMethods['toggleService'];
  // BLOAT-01 controllers
  declare isTextEntry: NavigationMethods['isTextEntry'];
  declare onGlobalKeydown: NavigationMethods['onGlobalKeydown'];
  declare runAction: NavigationMethods['runAction'];
  declare switchTab: NavigationMethods['switchTab'];
  declare refreshMonitor: NavigationMethods['refreshMonitor'];
  declare refreshDiagnostics: NavigationMethods['refreshDiagnostics'];
  declare refreshTimeline: NavigationMethods['refreshTimeline'];
  declare refreshPower: NavigationMethods['refreshPower'];
  declare refreshKernelParams: NavigationMethods['refreshKernelParams'];
  declare refreshDependencies: NavigationMethods['refreshDependencies'];
  declare refreshIntelligence: NavigationMethods['refreshIntelligence'];
  declare refreshGovernance: NavigationMethods['refreshGovernance'];
  declare refreshAmd: NavigationMethods['refreshAmd'];
  declare refreshFirmware: NavigationMethods['refreshFirmware'];
  declare refreshSystemd: NavigationMethods['refreshSystemd'];
  declare refreshAdvanced: NavigationMethods['refreshAdvanced'];
  declare refreshCodex: NavigationMethods['refreshCodex'];
  declare refreshLinuxDeep: NavigationMethods['refreshLinuxDeep'];
  declare refreshLinuxV3: NavigationMethods['refreshLinuxV3'];
  declare refreshLinuxV4: NavigationMethods['refreshLinuxV4'];
  declare refreshLinuxV5: NavigationMethods['refreshLinuxV5'];
  declare refreshLinuxV6: NavigationMethods['refreshLinuxV6'];
  declare refreshLinuxV7: NavigationMethods['refreshLinuxV7'];
  declare refreshHealth: NavigationMethods['refreshHealth'];
  declare refreshStability: NavigationMethods['refreshStability'];
  declare refreshMemory: NavigationMethods['refreshMemory'];
  declare refreshSecurity: NavigationMethods['refreshSecurity'];
  declare refreshPsi: NavigationMethods['refreshPsi'];
  declare refreshSafety: NavigationMethods['refreshSafety'];
  declare refreshAutomation: NavigationMethods['refreshAutomation'];
  declare getPerfSnapshot: NavigationMethods['getPerfSnapshot'];
  declare confirmProfileApply: ModalMethods['confirmProfileApply'];
  declare ensureServiceDetailPanel: ModalMethods['ensureServiceDetailPanel'];
  declare showServiceDetails: ModalMethods['showServiceDetails'];
  declare closeServiceDetails: ModalMethods['closeServiceDetails'];
  declare getFedoraUsageInfo: ModalMethods['getFedoraUsageInfo'];
  declare getUsageScenarios: ModalMethods['getUsageScenarios'];
  declare optimizationMeasure: OptimizationActionsMethods['optimizationMeasure'];
  declare optimizationRecommend: OptimizationActionsMethods['optimizationRecommend'];
  declare optimizationPreview: OptimizationActionsMethods['optimizationPreview'];
  declare optimizationApply: OptimizationActionsMethods['optimizationApply'];
  declare optimizationVerify: OptimizationActionsMethods['optimizationVerify'];
  declare optimizationRollback: OptimizationActionsMethods['optimizationRollback'];
  declare optimizationHistory: OptimizationActionsMethods['optimizationHistory'];
  declare optimizationFullCycle: OptimizationActionsMethods['optimizationFullCycle'];
  declare optimizationRegression: OptimizationActionsMethods['optimizationRegression'];
  declare optimizationBisect: OptimizationActionsMethods['optimizationBisect'];
  declare optimizationProviders: OptimizationActionsMethods['optimizationProviders'];
  declare benchmarkQuick: OptimizationActionsMethods['benchmarkQuick'];
  declare benchmarkFull: OptimizationActionsMethods['benchmarkFull'];
  declare benchmarkVerify: OptimizationActionsMethods['benchmarkVerify'];
  declare benchmarkThermalSoak: OptimizationActionsMethods['benchmarkThermalSoak'];
  declare benchmarkProfileAb: OptimizationActionsMethods['benchmarkProfileAb'];
  declare optimizationBootLab: OptimizationActionsMethods['optimizationBootLab'];

  readonly api: RendererApi;
  readonly appearance: AppearanceManager;
  readonly notifications: NotificationManager;
  readonly bindings: ReturnType<typeof resolveBindings>['bindings'];
  readonly keybindingWarnings: ReturnType<typeof resolveBindings>['warnings'];
  readonly optimizationUI: OptimizationLoopUI;
  readonly benchmarkLabUI: BenchmarkLabUI;
  readonly safety: SafetyView;
  readonly automation: AutomationView;
  readonly palette: CommandPalette;
  readonly help: HelpOverlay;
  readonly store: AppState<RendererState>;
  readonly listeners: AbortController;
  readonly monitor!: MonitorView;
  readonly diagnostics!: DiagnosticsView;
  readonly timeline!: TimelineView;
  readonly power!: PowerView;
  readonly sensitiveActionFlow!: SensitiveActionFlow;
  readonly kernelParams!: KernelParamsView;
  readonly dependencies!: DependenciesView;
  readonly intelligence!: IntelligenceView;
  readonly governance!: GovernanceView;
  readonly amd!: AmdView;
  readonly firmware!: FirmwareView;
  readonly psi!: PsiView;
  readonly memory!: MemoryView;
  readonly security!: SecurityView;
  readonly stability!: StabilityView;
  readonly health!: HealthView;
  readonly codex!: CodexView;
  readonly linuxDeep!: LinuxDeepView;
  readonly linuxV3!: LinuxV3View;
  readonly linuxV4!: LinuxV4View;
  readonly linuxV5!: LinuxV5View;
  readonly linuxV6!: LinuxV6View;
  readonly linuxV7!: LinuxV7View;
  readonly advanced!: AdvancedView;
  readonly systemd!: SystemdView;
  readonly debouncedServiceSearch: Debounced<[string]>;
  readonly debouncedProcessSearch: Debounced<[string]>;
  readonly throttledRenderServices: Throttled<[]>;
  readonly throttledRenderProcesses: Throttled<[]>;
  readonly loadedTabs: Set<string>;
  reloadGeneration: number;
  initialLoadGeneration: number;
  reloadPromise: Promise<void> | null;
  tooltipAbort: AbortController | null;
  customAbort: AbortController | null;
  serviceDetailBound: boolean;
  currentAuthTab = 'services';
  developerModeEnabled = false;
  sudoCachePresetId = '15s';
  sudoCacheScope: 'app-wide' | 'per-tab' = 'per-tab';
  _sudoPresets: SudoPreset[] = [];
  _safetyHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  unsubscribePsiTriggers: (() => void) | null = null;
  unsubscribeSafetyRecovery: (() => void) | null = null;
  releaseServiceDetailFocus: (() => void) | null = null;
  serviceDetailOpener: Element | null = null;
  tooltips: Record<string, HTMLElement> = {};
  _lastOptimizationMeasure: Record<string, unknown> | null = null;
  _lastOptimizationRecommend: Record<string, unknown> | null = null;
  _lastOptimizationFix: OptimizationFix | null = null;

  constructor() {
    this.api = requireRendererApi();
    this.appearance = new AppearanceManager();
    this.notifications = new NotificationManager();

    // Command layer. The GUI reads keybindings from localStorage rather than
    // the TUI's config file — the renderer is sandboxed and has no filesystem
    // access — but both frontends resolve them against the same registry, so a
    // key means the same thing in both.
    const { bindings, warnings } = resolveBindings(loadUserKeybindings(), ACTIONS);
    this.bindings = bindings;
    this.keybindingWarnings = warnings;
    this.optimizationUI = new OptimizationLoopUI({
      api: this.api,
      notify: (msg, type) => this.showNotification(msg, type),
      reload: () => this.reloadData(),
    });
    this.benchmarkLabUI = new BenchmarkLabUI({
      api: this.api,
      notify: (msg, type) => this.showNotification(msg, type),
    });
    this.safety = new SafetyView({
      api: this.api,
      notify: (msg, type) => this.showNotification(msg, type),
    });
    this.automation = new AutomationView({
      api: this.api,
      notify: (msg, type) => this.showNotification(msg, type),
    });

    this.palette = new CommandPalette({
      bindings,
      onRun: actionId => this.runAction(actionId),
      // Over the bridge, because the sources (/proc, journalctl, fwupd) do not
      // exist in the sandbox.
      search: query => this.api.globalSearch(query)
    });
    this.help = new HelpOverlay({ bindings });
    this.store = new AppState<RendererState>({
      customMode: false,
      services: [],
      processes: [],
      serviceSearch: '',
      processSearch: '',
      activeProfileKey: null,
      processView: loadProcessView(),
      pendingActions: new Set<string>()
    }, { persist: ['processView'], persistDebounceMs: 50 });
    if (!PROCESS_VIEW_IDS.includes(this.processView)) this.processView = DEFAULT_PROCESS_VIEW;
    this.reloadGeneration = 0;
    this.initialLoadGeneration = 0;
    this.reloadPromise = null;
    this.listeners = new AbortController();
    this.tooltipAbort = null;
    this.customAbort = null;
    this.serviceDetailBound = false;
    this.debouncedServiceSearch = debounce((value) => {
      this.serviceSearch = value;
      this.throttledRenderServices();
    }, SEARCH_DEBOUNCE_MS);
    this.debouncedProcessSearch = debounce((value) => {
      this.processSearch = value;
      this.throttledRenderProcesses();
    }, SEARCH_DEBOUNCE_MS);
    this.throttledRenderServices = throttle(() => this.renderServices(), RENDER_THROTTLE_MS);
    this.throttledRenderProcesses = throttle(() => this.renderProcesses(), RENDER_THROTTLE_MS);
    // Lazy-load heavy tabs: track which ones have been activated once.
    this.loadedTabs = new Set(['services']);
    bootstrapRendererViews(this);
    mountRendererUi(this);
  }

  // Surface main-process PSI trigger events in the notification center so the
  // user learns why an automatic remediation (renice, cache drop, …) happened.
  subscribeSafetyRecovery() {
    this.unsubscribeSafetyRecovery = this.api.onSafetyRecoveryComplete((payload) => {
      const recoveryResult = asRecord(payload);
      const count = Math.max(0, Math.floor(finiteNumber(recoveryResult?.recovered)));
      if (count > 0) {
        this.showNotification(t('safetyRecoveryNotice', { count }), 'warning', { persistent: true });
      }
    });
  }

  startSafetyHeartbeat() {
    const tick = () => {
      this.api.safetyHeartbeat().catch((error: unknown) => {
        logWarn('Safety heartbeat failed:', sanitizeErrorMessage(error));
      });
    };
    tick();
    this._safetyHeartbeatTimer = setInterval(tick, 15_000);
  }

  setupScrollPolish() {
    setupScrollPolishFn(this as never);
  }




  async setupDeveloperSettings() {
    this.developerModeEnabled = false;
    this.sudoCachePresetId = '15s';
    this.sudoCacheScope = 'per-tab';
    this._sudoPresets = [
      { id: '15s', ms: 15000, label: '15 seconds — recommended', color: 'yellow' },
      { id: '30s', ms: 30000, label: '30 seconds — moderate risk', color: 'orange' },
      { id: '45s', ms: 45000, label: '45 seconds — HIGH RISK', color: 'red' },
      { id: '60s', ms: 60000, label: '1 minute — EXTREMELY DANGEROUS', color: 'red' },
    ];
    try {
      const snap = await this.api.getDeveloperSettings();
      this.applyDeveloperSettingsSnapshot(snap);
    } catch {
      this.developerModeEnabled = false;
    }
    this.applyDeveloperModeUi();
    this.bindDeveloperSettingsControls();
  }

  applyDeveloperSettingsSnapshot(value: unknown): void {
    applyDeveloperSettingsSnapshotFn(this as never, value);
  }


  bindDeveloperSettingsControls() {
    bindDeveloperSettingsControlsFn(this as never);
  }


  applyDeveloperModeUi() {
    applyDeveloperModeUiFn(this as never);
  }

  setupSettingsSubTabs() {
    setupSettingsSubTabsFn(this as never);
  }

  subscribePsiTriggers() {
    this.unsubscribePsiTriggers = this.api.onPsiTriggerFired((payload) => {
      const trigger = asRecord(payload);
      const resource = textValue(trigger?.resource, 128) ?? '?';
      const action = textValue(trigger?.action, 128) ?? 'notify';
      this.showNotification(t('psiTriggerFired', { resource, action }), 'warning', {
        groupKey: `psi-trigger:${textValue(trigger?.triggerId, 128) ?? resource}`
      });
    });
  }

  formatErrors(errors: unknown): string {
    return formatErrorsFn(errors);
  }

  setInitialLoading(isLoading: boolean): void {
    setInitialLoadingFn(isLoading);
  }

  safeRender<Result>(label: string, fn: () => Result): Result | undefined {
    return safeRenderFn(this as never, label, fn);
  }

  async runInitialLoad() {
    await runInitialLoad(this as never);
  }

  get customMode(): boolean { return this.store.get().customMode; }
  set customMode(value: boolean) { this.store.set({ customMode: value }); }
  get services(): readonly RendererService[] { return this.store.get().services; }
  set services(value: readonly RendererService[]) { this.store.set({ services: value }); }
  get processes(): readonly RendererProcess[] { return this.store.get().processes; }
  set processes(value: readonly RendererProcess[]) { this.store.set({ processes: value }); }
  get serviceSearch(): string { return this.store.get().serviceSearch; }
  set serviceSearch(value: string) { this.store.set({ serviceSearch: value }); }
  get processSearch(): string { return this.store.get().processSearch; }
  set processSearch(value: string) { this.store.set({ processSearch: value }); }
  get activeProfileKey(): string | null { return this.store.get().activeProfileKey; }
  set activeProfileKey(value: string | null) { this.store.set({ activeProfileKey: value }); }
  get processView(): ProcessViewId { return this.store.get().processView; }
  set processView(value: ProcessViewId) { this.store.set({ processView: value }); }
  get pendingActions(): ReadonlySet<string> { return this.store.get().pendingActions; }

  startAction(key: string): boolean {
    return startActionFn(this as never, key);
  }

  finishAction(key: string): void {
    finishActionFn(this as never, key);
  }

  setupGlobalErrorHandling() {
    setupGlobalErrorHandlingFn(this as never);
  }

  destroy() {
    destroyRendererFn(this as never);
  }

  setupEventListeners() {
    setupEventListenersFn(this as never);
  }


  // BLOAT-01: isTextEntry + onGlobalKeydown → controllers/gui-navigation.ts

  // --- Configuration export / import -----------------------------------------

  // The renderer's own preferences, in the shape config-portability-service
  // expects. Main adds the hardware profile — the renderer is sandboxed and
  // cannot read /sys or /etc itself.
  configSnapshot(): Record<string, unknown> {
    return configSnapshotFn(this);
  }

  async exportConfiguration(): Promise<void> {
    await exportConfigurationFn(this);
  }

  async importConfiguration(): Promise<void> {
    await importConfigurationFn(this);
  }

  applyImportedConfig(value: unknown): number {
    return applyImportedConfigFn(this, value);
  }

  // BLOAT-01: runAction/switchTab/refresh* → controllers/gui-navigation.ts

  async applyDiagnosisFix(findingId: string): Promise<void> {
    await applyDiagnosisFixFn(this, findingId);
  }

  renderComparison(report: ComparisonReport | null): void {
    renderComparisonFn(report);
  }

  async applyProfile(profileKey: string): Promise<void> {
    await applyProfileFn(this, profileKey);
  }

  syncProcessView(viewId: ProcessViewId, { skipMonitor = false }: { skipMonitor?: boolean } = {}): void {
    this.processView = viewId;
    this.renderProcesses();
    if (!skipMonitor) {
      this.monitor.setProcessView(viewId);
    }
  }

  setProcessView(viewId: ProcessViewId): void {
    this.syncProcessView(viewId);
  }

  showNotification(
    message: string,
    type: NotificationType = 'info',
    options: NotificationOptions = {},
  ): number {
    return this.notifications.notify(message, type, options);
  }

  async undoLastAction(): Promise<void> {
    await undoLastActionFn(this);
  }

  async redoLastAction(): Promise<void> {
    await redoLastActionFn(this);
  }

  async exportSessionReport(): Promise<void> {
    await exportSessionReportFn(this);
  }

  // BLOAT-01: optimization/benchmark actions → mixins/optimization-actions.ts

  setActiveProfile(profileKey: string | null): void {
    setActiveProfileFn(this as never, profileKey);
  }

  async loadActiveProfile(): Promise<void> {
    await loadActiveProfileFn(this as never);
  }

  isStaleReload(generation: number): boolean {
    return isStaleReloadFn(this as never, generation);
  }

  async reloadData(): Promise<void> {
    await reloadDataFn(this as never);
  }

  async performReloadData(): Promise<void> {
    await performReloadDataFn(this as never);
  }


  // Extracted: renderServices

  setupSmartTooltips(): void {
    setupSmartTooltipsFn(this as never);
  }

  positionTooltipSmart(item: HTMLElement, tooltip: HTMLElement, overlayMode: boolean) {
    positionTooltipSmartFn(item, tooltip, overlayMode);
  }


  // BLOAT-01: service detail modals → controllers/gui-modals.ts

    async killProcessById(pid: number): Promise<void> {
    const actionKey = `process:${pid}`;
    if (!this.startAction(actionKey)) return;
    try {
      const result = parseActionResult(await this.api.killProcess(pid));
      this.showNotification(
        result.success ? t('processTerminated', { pid }) : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      await this.reloadData();
      if (document.getElementById('monitor')?.classList.contains('active')) {
        await this.refreshMonitor();
      }
    } catch (error) {
      this.showNotification(t('processActionFailed', { error: sanitizeErrorMessage(error) }), 'error');
    } finally {
      this.finishAction(actionKey);
    }
  }
}
// Apply mixins before any GUIRenderer is constructed so the prototype is
Object.assign(GUIRenderer.prototype,
  servicesMixin,
  processesMixin,
  customModeMixin,
  navigationMixin,
  modalMixin,
  optimizationActionsMixin,
);

let activeRenderer: GUIRenderer | null = null;
let pollingCoordinator: GuiPollingCoordinator | null = null;

async function initializeGui(): Promise<void> {
  try {
    await i18n.init();
  } catch (error) {
    logError('Application initialization failed:', error);
    const alert = document.createElement('main');
    alert.setAttribute('role', 'alert');
    const title = document.createElement('h1');
    title.textContent = 'Performance Mode Manager could not start';
    const detail = document.createElement('p');
    detail.textContent = sanitizeErrorMessage(error);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => window.location.reload());
    alert.append(title, detail, retry);
    document.body.replaceChildren(alert);
    retry.focus();
    return;
  }
  const renderer = new GUIRenderer();
  activeRenderer = renderer;
  // BLOAT-01: polling lives in GuiPollingCoordinator
  pollingCoordinator = new GuiPollingCoordinator({
    api: renderer.api,
    timeline: renderer.timeline,
    refreshMonitor: () => renderer.refreshMonitor(),
    refreshTimeline: () => renderer.refreshTimeline(),
    destroy: () => {
      activeRenderer?.destroy();
      activeRenderer = null;
      pollingCoordinator = null;
    },
  });
  pollingCoordinator.start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeGui, { once: true });
} else {
  initializeGui();
}
