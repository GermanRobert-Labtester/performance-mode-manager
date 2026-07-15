// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { DEFAULT_PROCESS_VIEW, PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { AppearanceManager } from './appearance.js';
import { MonitorView } from './gui-monitor.js';
import { DiagnosticsView } from './gui-diagnostics.js';
import { PowerView } from './gui-power.js';
import { SensitiveActionFlow } from './gui-sensitive-action.js';
import { KernelParamsView } from './gui-kernel-params.js';
import { DependenciesView } from './gui-dependencies.js';
import { IntelligenceView } from './gui-intelligence.js';
import { GovernanceView } from './gui-governance.js';
import { AmdView } from './gui-amd.js';
import { FirmwareView } from './gui-firmware.js';
import { SystemdView } from './gui-systemd.js';
import { AdvancedView } from './gui-advanced.js';
import { HealthView } from './gui-health.js';
import { StabilityView } from './gui-stability.js';
import { PsiView } from './gui-psi.js';
import { renderProcessPanel, renderProcessModes } from './gui-processes.js';
import { escapeHtml, updateHtml } from './gui-dom.js';
import { warn as logWarn, error as logError } from './log.js';
import { i18n, t } from './i18n.js';
import { trapFocus } from './a11y.js';
import { NotificationManager } from './notifications.js';
import { AppState } from './app-state.js';
import { recovery } from '../shared/error-recovery.js';
import {
  canonicalProcessName, KILLABLE_PROCESS_NAMES
} from '../shared/tuning/process-policy.js';
import { storageGet, storageSet } from './storage.js';
import { forEachSafe, mapSafe } from '../shared/safe-iter.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { debounce, throttle, getMemorySnapshot } from '../shared/perf/index.js';

const SEARCH_DEBOUNCE_MS = 150;
const STATS_POLL_INTERVAL_MS = 2000;
const PROCESS_VIEW_KEY = 'processView';
const RENDER_THROTTLE_MS = 100;

// Keep the legacy UI_STRINGS API as a compatibility boundary while its values
// come from the active catalogue. Existing and future renderers can use this
// object without bypassing runtime language switching.
const UI_STRINGS = {
  get SERVICE_DETAILS_TOOLTIP() { return t('detailsTooltip'); },
  get SERVICE_ACTIVE() { return t('active'); },
  get SERVICE_INACTIVE() { return t('inactive'); },
  get SERVICE_STOP() { return t('stop'); },
  get SERVICE_START() { return t('start'); },
  get FEDORA_INFO_TOOLTIP() { return t('fedoraTooltip'); }
};

function loadProcessView() {
  const saved = storageGet(PROCESS_VIEW_KEY, null);
  return PROCESS_VIEW_IDS.includes(saved) ? saved : DEFAULT_PROCESS_VIEW;
}

class GUIRenderer {
  constructor() {
    this.appearance = new AppearanceManager();
    this.notifications = new NotificationManager();
    this.store = new AppState({
      customMode: false,
      services: [],
      processes: [],
      serviceSearch: '',
      processSearch: '',
      activeProfileKey: null,
      processView: loadProcessView(),
      pendingActions: new Set()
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
    this.monitor = new MonitorView({
      getStats: () => recovery.run('extended-stats', () => window.api.getExtendedStats(), { retries: 1 }),
      onKill: (pid) => this.killProcessById(pid),
      onProcessViewChange: (viewId) => this.syncProcessView(viewId, { skipMonitor: true })
    });
    this.diagnostics = new DiagnosticsView({
      getFindings: () => recovery.run('diagnostics', () => window.api.getDiagnosticFindings(), { retries: 1 }),
      onApplyFix: (findingId) => this.applyDiagnosisFix(findingId)
    });
    this.power = new PowerView({
      getProcessPower: () => recovery.run('process-power', () => window.api.getProcessPower(), { retries: 1 }),
      getPowertopEstimates: () => recovery.run('powertop-estimates', () => window.api.getPowertopEstimates(), { retries: 1 })
    });
    this.sensitiveActionFlow = new SensitiveActionFlow({
      authSession: { authenticateFresh: () => window.api.authenticateFresh() }
    });
    this.kernelParams = new KernelParamsView({
      getKnownParams: () => recovery.run('kernel-params', () => window.api.getKnownKernelParams(), { retries: 1 }),
      getCurrentCmdline: () => recovery.run('cmdline', () => window.api.getCurrentCmdline(), { retries: 1 }),
      applyKernelParam: (key, value) => window.api.applyKernelParam(key, value),
      sensitiveActionFlow: this.sensitiveActionFlow,
      notify: (message, type) => this.showNotification(message, type)
    });
    this.dependencies = new DependenciesView({
      checkDependency: (id) => window.api.checkDependency(id),
      installDependency: (id) => window.api.installDependency(id),
      reinstallDependency: (id) => window.api.reinstallDependency(id),
      removeDependency: (id) => window.api.removeDependency(id),
      notify: (message, type) => this.showNotification(message, type)
    });
    this.intelligence = new IntelligenceView({
      getSystemIntelligence: () => recovery.run('system-intelligence', () => window.api.getSystemIntelligence(), { retries: 1 }),
      getBootPlotSvg: () => window.api.getBootPlotSvg(),
      onApplyFix: (fix) => window.api.applyIntelligenceFix(fix),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.governance = new GovernanceView({
      getGovernanceSnapshot: () => recovery.run('governance', () => window.api.getGovernanceSnapshot(), { retries: 1 }),
      setCgroupLimits: (payload) => window.api.setCgroupLimits(payload),
      removeCgroupLimits: (payload) => window.api.removeCgroupLimits(payload),
      generateHealthReport: () => window.api.generateHealthReport(),
      listConfigSnapshots: () => window.api.listConfigSnapshots(),
      rollbackConfigSnapshot: (id) => window.api.rollbackConfigSnapshot(id),
      runBenchmark: () => window.api.runBenchmark(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.amd = new AmdView({
      getAmdSnapshot: () => recovery.run('amd', () => window.api.getAmdSnapshot(), { retries: 1 }),
      applyRyzenadjProfile: (id) => window.api.applyRyzenadjProfile(id),
      installRyzenadjService: (id) => window.api.installRyzenadjService(id),
      applyAmdGpuDpmLevel: (payload) => window.api.applyAmdGpuDpmLevel(payload),
      applyKernelParam: (key, value) => window.api.applyKernelParam(key, value),
      authenticateFresh: () => window.api.authenticateFresh(),
      runBenchmark: () => window.api.runBenchmark(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.firmware = new FirmwareView({
      getFirmwareSnapshot: () => recovery.run('firmware', () => window.api.getFirmwareSnapshot(), { retries: 1 }),
      setFirmwarePolicy: (category, action) => window.api.setFirmwarePolicy(category, action),
      stageFirmwareUpdates: (ids) => window.api.stageFirmwareUpdates(ids),
      clearFirmwareStaging: () => window.api.clearFirmwareStaging(),
      enableFwupdRefresh: () => window.api.enableFwupdRefresh(),
      captureFirmwareValidation: (mode) => window.api.captureFirmwareValidation(mode),
      setBatteryChargeThreshold: (percent) => window.api.setBatteryChargeThreshold(percent),
      applyFirmwareUpdate: (id) => window.api.applyFirmwareUpdate(id),
      authenticateFresh: () => window.api.authenticateFresh(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.psi = new PsiView({
      getPsiSnapshot: () => recovery.run('psi', () => window.api.getPsiSnapshot(), { retries: 1 }),
      savePsiTriggers: (triggers) => window.api.savePsiTriggers(triggers),
      updatePsiBaseline: () => window.api.updatePsiBaseline(),
      applyPsiRemediation: (action) => window.api.applyPsiRemediation(action),
      authenticateFresh: () => window.api.authenticateFresh(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.stability = new StabilityView({
      getDesktopStabilitySnapshot: (wl) => recovery.run('desktop-stability', () => window.api.getDesktopStabilitySnapshot(wl), { retries: 1 }),
      applyWatchdogSysctl: (key, value) => window.api.applyWatchdogSysctl(key, value),
      applyPanicSysctl: (key, value) => window.api.applyPanicSysctl(key, value),
      applySchedulerPreset: (id) => window.api.applySchedulerPreset(id),
      applyProcessNice: (pid, nice) => window.api.applyProcessNice(pid, nice),
      applyProcessIonice: (pid, cls, lvl) => window.api.applyProcessIonice(pid, cls, lvl),
      applyCpulimit: (pid, pct) => window.api.applyCpulimit(pid, pct),
      setSystemdWatchdog: (r, b) => window.api.setSystemdWatchdog(r, b),
      authenticateFresh: () => window.api.authenticateFresh(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.health = new HealthView({
      getSystemHealthSnapshot: () => recovery.run('system-health', () => window.api.getSystemHealthSnapshot(), { retries: 1 }),
      vacuumJournal: (size) => window.api.vacuumJournal(size),
      setJournaldMaxUse: (value) => window.api.setJournaldMaxUse(value),
      setUsbAutosuspend: (p, enable) => window.api.setUsbAutosuspend(p, enable),
      purgeCoredumps: () => window.api.purgeCoredumps(),
      updateCoredumpConf: (patch) => window.api.updateCoredumpConf(patch),
      installMotdScript: (script) => window.api.installMotdScript(script),
      cleanPackageCache: (cat) => window.api.cleanPackageCache(cat),
      applyDnsOverTls: (provider) => window.api.applyDnsOverTls(provider),
      authenticateFresh: () => window.api.authenticateFresh(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.advanced = new AdvancedView({
      getAdvancedTuningSnapshot: (workload) => recovery.run('advanced-tuning', () => window.api.getAdvancedTuningSnapshot(workload), { retries: 1 }),
      applyThpPolicy: (policy) => window.api.applyThpPolicy(policy),
      applyTcpCongestion: (algo) => window.api.applyTcpCongestion(algo),
      applyRealtimeSched: (pid, priority) => window.api.applyRealtimeSched(pid, priority),
      applyIntelligenceFix: (fix) => window.api.applyIntelligenceFix(fix),
      setWorkload: (wl) => window.api.setWorkload(wl),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.systemd = new SystemdView({
      getSystemOpsSnapshot: () => recovery.run('systemd', () => window.api.getSystemOpsSnapshot(), { retries: 1 }),
      previewHardening: (unit) => window.api.getServiceSecurityDetail(unit),
      applyHardening: (unit) => window.api.applyHardeningOverride(unit),
      migrateCron: (id) => window.api.migrateCronEntry(id),
      commitEtcConfig: (label) => window.api.commitEtcConfigSnapshot(label),
      applyDracutOptimized: () => window.api.applyDracutOptimizedConf(),
      regenerateInitramfs: () => window.api.regenerateInitramfs(),
      applySchedulerTunable: (key, value) => window.api.applySchedulerTunable(key, value),
      runKconfigTuneStep: () => window.api.runKconfigTuneStep(),
      getServiceSecurityDetail: (unit) => window.api.getServiceSecurityDetail(unit),
      authenticateFresh: () => window.api.authenticateFresh(),
      notify: (message, type) => this.showNotification(message, type),
    });
    this.appearance.init();
    forEachSafe(document.querySelectorAll('.icon'), icon => {
      icon.setAttribute('aria-hidden', 'true');
    }, { label: 'icon-a11y' });
    this.notifications.mount();
    this.setupGlobalErrorHandling();
    this.monitor.mount();
    this.diagnostics.mount();
    this.power.mount();
    this.kernelParams.mount();
    this.dependencies.mount();
    this.intelligence.mount();
    this.governance.mount();
    this.amd.mount();
    this.firmware.mount();
    this.systemd.mount();
    this.advanced.mount();
    this.health.mount();
    this.stability.mount();
    this.psi.mount();
    this.setupEventListeners();
    this.setActiveProfile(null);
    this.runInitialLoad();
  }

  formatErrors(errors) {
    return mapSafe(errors, error => sanitizeErrorMessage(
      error?.cause?.message || error?.message || error
    ), { label: 'formatErrors', skipNull: true })
      .filter(Boolean)
      .join('; ');
  }

  setInitialLoading(isLoading) {
    const services = document.getElementById('services-list');
    const processes = document.getElementById('processes-list');
    for (const el of [services, processes]) {
      if (!el) continue;
      el.setAttribute('aria-busy', String(isLoading));
    }
    let banner = document.getElementById('app-loading-banner');
    if (isLoading) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'app-loading-banner';
        banner.className = 'loading app-loading-banner';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-live', 'polite');
        const main = document.getElementById('main-content') || document.body;
        main.prepend(banner);
      }
      banner.textContent = t('loadingApplication');
      banner.hidden = false;
    } else if (banner) {
      banner.hidden = true;
      banner.remove();
    }
  }

  safeRender(label, fn) {
    try {
      return fn();
    } catch (error) {
      logError(`UI render failed (${label}):`, error);
      this.showNotification(t('unexpectedError', { error: error?.message || String(error) }), 'error', {
        persistent: true,
        groupKey: `render-error:${label}`
      });
      return undefined;
    }
  }

  async runInitialLoad() {
    const token = ++this.initialLoadGeneration;
    this.setInitialLoading(true);
    try {
      // Critical path first (services + active profile), then processes. This
      // improves first-paint time: the Services tab becomes useful before ps.
      const profilePromise = this.loadActiveProfile();
      const servicesResult = await Promise.allSettled([
        recovery.run('services', () => window.api.getServices(), { retries: 2 })
      ]);
      if (token !== this.initialLoadGeneration) return;

      const serviceSettled = servicesResult[0] ?? {
        status: 'rejected',
        reason: new Error('Missing services result')
      };
      if (serviceSettled.status === 'fulfilled' && Array.isArray(serviceSettled.value)) {
        this.services = serviceSettled.value;
        this.notifications.resolveGroup('load-services');
        this.safeRender('services', () => this.renderServices());
      }

      const processesResult = await Promise.allSettled([
        recovery.run('processes', () => window.api.getProcesses(), { retries: 2 })
      ]);
      if (token !== this.initialLoadGeneration) return;
      const processSettled = processesResult[0] ?? {
        status: 'rejected',
        reason: new Error('Missing processes result')
      };
      if (processSettled.status === 'fulfilled' && Array.isArray(processSettled.value)) {
        this.processes = processSettled.value;
        this.notifications.resolveGroup('load-processes');
        this.safeRender('processes', () => this.renderProcesses());
      }

      await profilePromise;
      if (token !== this.initialLoadGeneration) return;

      document.getElementById('services-list')?.setAttribute('aria-busy', 'false');
      document.getElementById('processes-list')?.setAttribute('aria-busy', 'false');

      const failures = [serviceSettled, processSettled]
        .filter(result => result.status === 'rejected')
        .map(result => result.reason);
      if (failures.length === 0) {
        this.notifications.resolveGroup('initial-load-failed');
        return;
      }

      const message = this.formatErrors(failures);
      logError('Initial GUI load failed:', failures);
      this.showNotification(t('initialLoadFailed', { error: message }), 'error', {
        persistent: true,
        groupKey: 'initial-load-failed',
        actions: [{
          label: t('retry'),
          onClick: () => { this.runInitialLoad().catch(() => {}); }
        }]
      });
    } catch (error) {
      if (token !== this.initialLoadGeneration) return;
      logError('Initial GUI load crashed:', error);
      this.showNotification(t('initialLoadFailed', { error: error?.message || String(error) }), 'error', {
        persistent: true,
        groupKey: 'initial-load-failed',
        actions: [{
          label: t('retry'),
          onClick: () => { this.runInitialLoad().catch(() => {}); }
        }]
      });
    } finally {
      if (token === this.initialLoadGeneration) this.setInitialLoading(false);
    }
  }

  get customMode() { return this.store.get().customMode; }
  set customMode(value) { this.store.set({ customMode: value }); }
  get services() { return this.store.get().services; }
  set services(value) { this.store.set({ services: value }); }
  get processes() { return this.store.get().processes; }
  set processes(value) { this.store.set({ processes: value }); }
  get serviceSearch() { return this.store.get().serviceSearch; }
  set serviceSearch(value) { this.store.set({ serviceSearch: value }); }
  get processSearch() { return this.store.get().processSearch; }
  set processSearch(value) { this.store.set({ processSearch: value }); }
  get activeProfileKey() { return this.store.get().activeProfileKey; }
  set activeProfileKey(value) { this.store.set({ activeProfileKey: value }); }
  get processView() { return this.store.get().processView; }
  set processView(value) { this.store.set({ processView: value }); }
  get pendingActions() { return this.store.get().pendingActions; }

  startAction(key) {
    if (this.pendingActions.has(key)) return false;
    this.store.set({ pendingActions: new Set([...this.pendingActions, key]) });
    return true;
  }

  finishAction(key) {
    const pendingActions = new Set(this.pendingActions);
    pendingActions.delete(key);
    this.store.set({ pendingActions });
  }

  setupGlobalErrorHandling() {
    const { signal } = this.listeners;
    window.addEventListener('error', event => {
      // Keep the shell alive: report, prevent default where possible, and
      // re-render critical lists so one bad component cannot blank the app.
      event.preventDefault?.();
      const message = event.error?.message || event.message;
      logError('Uncaught renderer error:', event.error ?? event.message);
      this.showNotification(t('unexpectedError', { error: message }), 'error', {
        persistent: true,
        groupKey: `runtime-error:${message}`
      });
      this.safeRender('services-recovery', () => this.renderServices());
      this.safeRender('processes-recovery', () => this.renderProcesses());
    }, { signal });
    window.addEventListener('unhandledrejection', event => {
      // Prevent Electron from treating this as a fatal renderer crash.
      event.preventDefault();
      const message = event.reason?.message || String(event.reason);
      logError('Unhandled promise rejection:', event.reason);
      this.showNotification(t('unexpectedError', { error: message }), 'error', {
        persistent: true,
        groupKey: `promise-error:${message}`
      });
    }, { signal });
  }

  destroy() {
    this.initialLoadGeneration += 1;
    this.setInitialLoading(false);
    this.listeners.abort();
    this.tooltipAbort?.abort();
    this.customAbort?.abort();
    this.debouncedServiceSearch.cancel();
    this.debouncedProcessSearch.cancel();
    this.throttledRenderServices?.cancel?.();
    this.throttledRenderProcesses?.cancel?.();
    this.store?.destroy?.();
    this.monitor.destroy?.();
    this.diagnostics.destroy?.();
    this.power?.destroy?.();
    this.kernelParams?.destroy?.();
    this.dependencies?.destroy?.();
    this.intelligence?.destroy?.();
    this.governance?.destroy?.();
    this.amd?.destroy?.();
    this.firmware?.destroy?.();
    this.systemd?.destroy?.();
    this.notifications.destroy?.();
    this.releaseServiceDetailFocus?.();
    this.releaseServiceDetailFocus = null;
  }

  setupEventListeners() {
    const { signal } = this.listeners;
    // Profile buttons (excludes the Custom Mode toggle, which only opens the custom panel)
    forEachSafe(document.querySelectorAll('.profile-btn:not(#custom-toggle)'), btn => {
      btn.addEventListener('click', (e) => {
        const profile = e.currentTarget?.dataset?.profile;
        if (profile) this.applyProfile(profile).catch?.(err => {
          logWarn('Profile apply failed:', err);
        });
      }, { signal });
    }, { label: 'bind-profile-btns' });

    // Tabs
    forEachSafe(document.querySelectorAll('.tab-btn'), btn => {
      btn.addEventListener('click', (e) => {
        this.switchTab(e.currentTarget.dataset.tab, e.currentTarget);
      }, { signal });
    }, { label: 'bind-tab-btns' });
    document.querySelector('.tabs')?.addEventListener('keydown', event => {
      const tabs = [...document.querySelectorAll('.tab-btn')];
      if (tabs.length === 0) return;
      const index = tabs.indexOf(document.activeElement);
      if (index < 0) return;
      let next = null;
      const direction = document.documentElement.dir === 'rtl' ? -1 : 1;
      if (event.key === 'ArrowRight') next = (index + direction + tabs.length) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index - direction + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      if (next === null || !tabs[next]) return;
      event.preventDefault();
      tabs[next].focus();
      this.switchTab(tabs[next].dataset.tab, tabs[next]);
    }, { signal });

    // Custom mode toggle
    document.getElementById('custom-toggle')?.addEventListener('click', () => {
      this.toggleCustomMode();
    }, { signal });

    // Search boxes (debounced — filtering re-walks the whole list)
    document.getElementById('service-search')?.addEventListener('input',
      (e) => this.debouncedServiceSearch(e.target.value),
      { signal });
    document.getElementById('process-search')?.addEventListener('input',
      (e) => this.debouncedProcessSearch(e.target.value),
      { signal });

    // One delegated listener per list instead of re-binding every action
    // button on each render.
    document.getElementById('services-list')?.addEventListener('click', (e) => {
      const infoIcon = e.target.closest('.info-icon');
      if (infoIcon) {
        e.stopPropagation();
        const serviceItem = infoIcon.closest('.service-item');
        if (serviceItem?.dataset.serviceName) this.showServiceDetails(serviceItem.dataset.serviceName);
        return;
      }
      const btn = e.target.closest('.action-btn');
      if (!btn) return;
      this.toggleService(btn.dataset.serviceName, btn.dataset.action);
    }, { signal });
    document.getElementById('processes-list')?.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-process-view]');
      if (viewBtn) {
        this.setProcessView(viewBtn.dataset.processView);
        return;
      }
      const btn = e.target.closest('.action-btn');
      if (btn) this.killProcessById(btn.dataset.pid);
    }, { signal });
    document.getElementById('process-modes')?.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-process-view]');
      if (viewBtn) this.setProcessView(viewBtn.dataset.processView);
    }, { signal });
    document.addEventListener('languagechange', () => {
      this.renderServices();
      this.renderProcesses();
      if (this.customMode) this.renderCustomModePicker();
      this.monitor.localize();
      this.diagnostics.render();
      const detailPanel = document.getElementById('service-detail-panel');
      detailPanel?.querySelector('.service-detail-title')?.replaceChildren(t('serviceDetails'));
      detailPanel?.querySelector('.service-detail-close')?.setAttribute('aria-label', t('close'));
    }, { signal });
    this.ensureServiceDetailPanel();
  }

  switchTab(tab, target) {
    forEachSafe(document.querySelectorAll('.tab-btn'), b => {
      const active = b === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    }, { label: 'switchTab-buttons' });
    forEachSafe(document.querySelectorAll('.tab-content'), tc => {
      const active = tc.id === tab;
      tc.classList.toggle('active', active);
      tc.hidden = !active;
    }, { label: 'switchTab-panels' });

    // Lazy-load non-critical tabs on first activation only.
    const firstVisit = !this.loadedTabs.has(tab);
    this.loadedTabs.add(tab);
    if (tab === 'monitor') {
      this.refreshMonitor()?.catch?.(err => logWarn('Monitor lazy refresh failed:', err));
    }
    if (tab === 'diagnostics') {
      this.refreshDiagnostics()?.catch?.(err => logWarn('Diagnostics lazy refresh failed:', err));
    }
    if (tab === 'power') {
      this.refreshPower()?.catch?.(err => logWarn('Power lazy refresh failed:', err));
    }
    if (tab === 'kernel-params') {
      this.refreshKernelParams()?.catch?.(err => logWarn('Kernel params lazy refresh failed:', err));
    }
    if (tab === 'dependencies') {
      this.refreshDependencies()?.catch?.(err => logWarn('Dependencies lazy refresh failed:', err));
    }
    if (tab === 'intelligence') {
      this.refreshIntelligence()?.catch?.(err => logWarn('Intelligence lazy refresh failed:', err));
    }
    if (tab === 'governance') {
      this.refreshGovernance()?.catch?.(err => logWarn('Governance lazy refresh failed:', err));
    }
    if (tab === 'amd') {
      this.refreshAmd()?.catch?.(err => logWarn('AMD lazy refresh failed:', err));
    }
    if (tab === 'firmware') {
      this.refreshFirmware()?.catch?.(err => logWarn('Firmware lazy refresh failed:', err));
    }
    if (tab === 'systemd') {
      this.refreshSystemd()?.catch?.(err => logWarn('System ops lazy refresh failed:', err));
    }
    if (tab === 'advanced') {
      this.refreshAdvanced()?.catch?.(err => logWarn('Advanced tuning lazy refresh failed:', err));
    }
    if (tab === 'health') {
      this.refreshHealth()?.catch?.(err => logWarn('Health lazy refresh failed:', err));
    }
    if (tab === 'stability') {
      this.refreshStability()?.catch?.(err => logWarn('Stability lazy refresh failed:', err));
    }
    if (tab === 'psi') {
      this.refreshPsi()?.catch?.(err => logWarn('PSI lazy refresh failed:', err));
    }
    if (tab === 'processes' && firstVisit) {
      this.throttledRenderProcesses();
    }
    if (tab === 'services' && firstVisit) {
      this.throttledRenderServices();
    }
  }

  refreshMonitor() {
    return this.monitor.refresh();
  }

  refreshDiagnostics() {
    return this.diagnostics.refresh();
  }

  refreshPower() {
    return this.power.refresh();
  }

  refreshKernelParams() {
    return this.kernelParams.refresh();
  }

  refreshDependencies() {
    return this.dependencies.refresh();
  }

  refreshIntelligence() {
    return this.intelligence.refresh();
  }

  refreshGovernance() {
    return this.governance.refresh();
  }

  refreshAmd() {
    return this.amd.refresh();
  }

  refreshFirmware() {
    return this.firmware.refresh();
  }

  refreshSystemd() {
    return this.systemd.refresh();
  }

  refreshAdvanced() {
    return this.advanced.refresh();
  }

  refreshHealth() {
    return this.health.refresh();
  }

  refreshStability() {
    return this.stability.refresh();
  }

  refreshPsi() {
    return this.psi.refresh();
  }

  /** Debug/perf: expose heap + cache stats without shipping a full profiler. */
  getPerfSnapshot() {
    return getMemorySnapshot();
  }

  async applyDiagnosisFix(findingId) {
    try {
      const result = await window.api.applyDiagnosisFix(findingId);
      this.showNotification(
        result.success ? t('fixApplied') : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      // Settle independently so one refresh failure cannot cancel the others.
      const refreshResults = await Promise.allSettled([
        this.diagnostics.refresh(),
        this.reloadData(),
        this.loadActiveProfile()
      ]);
      for (const settled of refreshResults) {
        if (settled.status === 'rejected') {
          logWarn('Post-fix refresh failed:', settled.reason);
        }
      }
    } catch (error) {
      this.showNotification(t('fixFailed', { error: error.message }), 'error');
    }
  }

  toggleCustomMode() {
    this.customMode = !this.customMode;
    const btn = document.getElementById('custom-toggle');
    btn.classList.toggle('active', this.customMode);
    btn.setAttribute('aria-expanded', String(this.customMode));

    if (this.customMode) {
      document.getElementById('custom-controls').style.display = 'block';
      this.renderCustomModePicker();
    } else {
      document.getElementById('custom-controls').style.display = 'none';
    }
  }

  renderCustomModePicker() {
    const controls = document.getElementById('custom-controls');
    const serviceOptions = this.services.map(s => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-service="${escapeHtml(s.name)}">
        ${escapeHtml(s.name)}${s.safe ? '' : ` <span class="caution-badge">⚠ ${t('caution')}</span>`}
      </label>
    `).join('') || `<p class="custom-empty">${t('noServices')}</p>`;

    const processNames = [...new Set(this.processes
      .map(p => canonicalProcessName(p.name))
      .filter(name => KILLABLE_PROCESS_NAMES.includes(name)))].slice(0, 30);
    const processOptions = processNames.map(name => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-process="${escapeHtml(name)}">
        ${escapeHtml(name)}
      </label>
    `).join('') || `<p class="custom-empty">${t('noProcesses')}</p>`;

    const html = `
      <div class="custom-mode-header">
        <h3>${t('customConfiguration')}</h3>
        <p>${t('quickPreset')}</p>
        <div class="quick-modes">
          <button type="button" class="mode-btn" data-mode="extreme-power">
            <span class="icon">🔌</span>
            <span>${t('extremePower')}</span>
          </button>
          <button type="button" class="mode-btn" data-mode="extreme-performance">
            <span class="icon">⚡</span>
            <span>${t('extremePerformance')}</span>
          </button>
        </div>
      </div>
      <div class="custom-sections">
        <div class="custom-section">
          <h4>${t('servicesToStop')}</h4>
          <div id="custom-services" class="custom-list">${serviceOptions}</div>
        </div>
        <div class="custom-section">
          <h4>${t('processesToKill')}</h4>
          <div id="custom-processes" class="custom-list">${processOptions}</div>
        </div>
      </div>
      <div class="custom-section">
        <h4>${t('advancedSettings')}</h4>
        <div class="custom-list">
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-governor-perf"> ${t('cpuPerformance')}
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-turbo"> ${t('turbo')}
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-swappiness-high"> ${t('swappiness')}
          </label>
        </div>
      </div>
      <button type="button" class="apply-custom-btn" id="apply-custom-btn">${t('applyCustom')}</button>
    `;
    if (updateHtml(controls, html)) this.attachCustomListeners();
  }

  attachCustomListeners() {
    this.customAbort?.abort();
    this.customAbort = new AbortController();
    const { signal } = this.customAbort;
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.applyProfile(e.currentTarget.dataset.mode);
      }, { signal });
    });

    document.getElementById('apply-custom-btn')?.addEventListener('click', () => {
      this.applyCustomConfig();
    }, { signal });
  }

  async applyCustomConfig() {
    const services = Array.from(document.querySelectorAll('[data-custom-service]:checked'))
      .map(el => el.dataset.customService);
    const processes = Array.from(document.querySelectorAll('[data-custom-process]:checked'))
      .map(el => el.dataset.customProcess);
    const governorPerf = document.getElementById('custom-governor-perf')?.checked;
    const turbo = document.getElementById('custom-turbo')?.checked;
    const swappinessHigh = document.getElementById('custom-swappiness-high')?.checked;

    const customProfile = {
      services,
      processes,
      settings: {
        cpuGovernor: governorPerf ? 'performance' : 'schedutil',
        turbo: !!turbo,
        swappiness: swappinessHigh ? 100 : 60,
      }
    };

    try {
      const result = await window.api.applyProfile(customProfile, 'custom');
      const message = result.success
        ? t('customApplied')
        : t('profileIssues', { issues: (result.warnings || [result.error]).filter(Boolean).join(', ') });
      this.showNotification(message, result.success ? 'success' : 'error');
      await this.loadActiveProfile();
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('customProfileFailed', { error: error.message }), 'error');
    }
  }

  confirmProfileApply(profileKey) {
    const confirmInfo = PROFILES_REQUIRING_CONFIRMATION[profileKey];
    if (!confirmInfo) return Promise.resolve(true);

    const profile = PROFILES[profileKey];
    return new Promise(resolve => {
      const opener = document.activeElement;
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';

      const actionsHtml = confirmInfo.actions.map(a => `<li>${escapeHtml(a)}</li>`).join('');
      const risksHtml = confirmInfo.risks?.length
        ? `<p class="confirm-risks"><strong>${t('pleaseNote')}</strong></p><ul class="confirm-risks">${confirmInfo.risks.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
        : '';

      overlay.innerHTML = `
        <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-summary" tabindex="-1">
          <h3 id="confirm-title">${escapeHtml(confirmInfo.title || profile?.name || profileKey)}</h3>
          <p id="confirm-summary">${escapeHtml(confirmInfo.summary || 'This profile makes aggressive system changes.')}</p>
          <p><strong>${t('whatWillHappen')}</strong></p>
          <ul>${actionsHtml}</ul>
          ${risksHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-confirm-cancel>${t('cancel')}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-confirm-apply>${t('applyAnyway')}</button>
          </div>
        </div>
      `;

      let releaseFocus = () => {};
      const cleanup = (confirmed) => {
        releaseFocus();
        overlay.remove();
        resolve(confirmed);
      };

      overlay.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => cleanup(false));
      overlay.querySelector('[data-confirm-apply]')?.addEventListener('click', () => cleanup(true));
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) cleanup(false);
      });

      document.body.appendChild(overlay);
      const dialog = overlay.querySelector('.confirm-dialog');
      releaseFocus = trapFocus(dialog, () => cleanup(false), opener);
      overlay.querySelector('[data-confirm-apply]')?.focus();
    });
  }

  async applyProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) {
      logError(`Unknown profile: ${profileKey}`);
      this.showNotification(t('unknownProfile', { profile: profileKey }), 'error');
      return;
    }

    const confirmed = await this.confirmProfileApply(profileKey);
    if (!confirmed) {
      this.showNotification(t('cancelled'), 'info');
      return;
    }

    const btn = document.querySelector(`[data-profile="${profileKey}"]`);
    if (btn) {
      btn.disabled = true;
      btn.classList.add('loading');
      btn.setAttribute('aria-busy', 'true');
    }

    // Show loading state
    this.showNotification(t('applyingProfile', { profile: profile.name }), 'info', { groupKey: `profile:${profileKey}:applying` });
    try {
      const result = await window.api.applyProfile(profile, profileKey);
      const message = result.success
        ? t('profileApplied')
        : t('profileIssues', { issues: (result.warnings || [result.error]).filter(Boolean).join(', ') });
      this.showNotification(message, result.success ? 'success' : 'error');
      await this.loadActiveProfile();
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('profileFailed', { error: error.message }), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('loading');
        btn.removeAttribute('aria-busy');
      }
    }
  }

  syncProcessView(viewId, { skipMonitor = false } = {}) {
    if (!PROCESS_VIEW_IDS.includes(viewId)) return;
    this.processView = viewId;
    this.renderProcesses();
    if (!skipMonitor) {
      this.monitor.setProcessView(viewId);
    }
  }

  setProcessView(viewId) {
    this.syncProcessView(viewId);
  }

  showNotification(message, type = 'info', options = {}) {
    return this.notifications.notify(message, type, options);
  }

  setActiveProfile(profileKey) {
    this.activeProfileKey = profileKey;
    forEachSafe(document.querySelectorAll('.profile-btn'), button => {
      const active = button.dataset.profile === profileKey;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }, { label: 'setActiveProfile' });
  }

  async loadActiveProfile() {
    try {
      this.setActiveProfile(await recovery.run('active-profile', () => window.api.getCurrentProfileKey(), { retries: 1 }));
    } catch (error) {
      logError('Could not load active profile:', error);
      this.showNotification(t('activeProfileFailed'), 'error');
    }
  }

  isStaleReload(generation) {
    return generation !== this.reloadGeneration;
  }

  async reloadData() {
    if (this.reloadPromise) return this.reloadPromise;
    this.reloadPromise = this.performReloadData();
    try {
      return await this.reloadPromise;
    } finally {
      this.reloadPromise = null;
    }
  }

  async performReloadData() {
    const generation = ++this.reloadGeneration;
    const [servicesResult, processesResult] = await Promise.allSettled([
      recovery.run('services', () => window.api.getServices(), { retries: 2 }),
      recovery.run('processes', () => window.api.getProcesses(), { retries: 2 })
    ]);
    if (this.isStaleReload(generation)) return;

    this.store.batch(() => {
      if (servicesResult.status === 'fulfilled') this.services = servicesResult.value;
      if (processesResult.status === 'fulfilled') this.processes = processesResult.value;
    });
    if (this.isStaleReload(generation)) return;

    if (servicesResult.status === 'fulfilled') {
      this.notifications.resolveGroup('load-services');
      this.renderServices();
    } else {
      const error = servicesResult.reason?.cause?.message || servicesResult.reason?.message || 'unknown error';
      const container = document.getElementById('services-list');
      updateHtml(container, `<div class="loading">${escapeHtml(t('failedToLoadServices', { error }))}</div>`);
      this.showNotification(t('failedToLoadServices', { error }), 'error', {
        persistent: true,
        groupKey: 'load-services',
        actions: [{ label: t('retry'), onClick: () => this.reloadData() }]
      });
    }
    if (this.isStaleReload(generation)) return;

    if (processesResult.status === 'fulfilled') {
      this.notifications.resolveGroup('load-processes');
      this.renderProcesses();
    } else {
      const error = processesResult.reason?.cause?.message || processesResult.reason?.message || 'unknown error';
      const container = document.getElementById('processes-list');
      updateHtml(container, `<div class="loading">${escapeHtml(t('failedToLoadProcesses', { error }))}</div>`);
      this.showNotification(t('failedToLoadProcesses', { error }), 'error', {
        persistent: true,
        groupKey: 'load-processes',
        actions: [{ label: t('retry'), onClick: () => this.reloadData() }]
      });
    }
    if (this.isStaleReload(generation)) return;

    if (this.customMode) this.renderCustomModePicker();
    document.getElementById('services-list')?.setAttribute('aria-busy', 'false');
    document.getElementById('processes-list')?.setAttribute('aria-busy', 'false');
  }

  renderServices() {
    return this.safeRender('services', () => {
    const container = document.getElementById('services-list');
    if (!container) return;

    const needle = this.serviceSearch.trim().toLowerCase();
    const services = needle
      ? this.services.filter(service => `${service.name} ${service.description || ''}`.toLowerCase().includes(needle))
      : this.services;
    if (services.length === 0) {
      updateHtml(container, `<div class="loading">${escapeHtml(t('noMatchingServices'))}</div>`);
      return;
    }

    const html = services.map(service => {
      const serviceInfo = SAFE_SERVICES[service.name] || {};
      const what = serviceInfo.what || service.description || 'No description available.';
      const impact = serviceInfo.impact || 'Unknown';
      const power = serviceInfo.power || '?';
      const isSafe = service.safe !== false;

      // Impact indicator badge
      const impactBadge = `
        <span class="impact-indicator impact-${impact.toLowerCase()}">
          ${impact} Impact
        </span>
      `;

      // Fedora-specific badge for relevant services
      const fedoraBadge = service.name.includes('ModemManager') || 
                          service.name.includes('irqbalance') ||
                          service.name.includes('thermald') ||
                          service.name.includes('switcheroo') ? 
        '<span class="fedora-badge">Fedora-Specific</span>' : '';

      // Detailed tooltip content
      const tooltipContent = `
        <div class="service-tooltip" data-tooltip-for="${escapeHtml(service.name)}">
          <strong>${escapeHtml(service.name)}</strong>
          <p>${escapeHtml(what)}</p>
          ${impactBadge}
          ${power ? `<p>Power impact: ${power}</p>` : ''}
          <p><em>${UI_STRINGS.SERVICE_DETAILS_TOOLTIP}</em></p>
        </div>
      `;

      return `
      <div class="service-item${isSafe ? '' : ' service-item-caution'}" data-service-name="${escapeHtml(service.name)}" role="listitem">
        ${tooltipContent}
        <div class="service-item-header">
          <div class="item-info">
            <span class="item-name">
              ${escapeHtml(service.name)}
              ${!isSafe ? `<span class="caution-badge" title="${t('safeCaution')}">⚠ ${t('caution')}</span>` : ''}
              ${fedoraBadge}
              <button type="button" class="info-icon" title="${t('fedoraTooltip')}" aria-label="${t('fedoraTooltip')}">ℹ️</button>
            </span>
            <span class="item-description">
              ${escapeHtml(service.description || '')}
              ${impactBadge}
            </span>
          </div>
          <div class="service-item-actions">
            <span class="status-badge ${service.active ? 'active' : 'inactive'}">
              ${service.active ? UI_STRINGS.SERVICE_ACTIVE : UI_STRINGS.SERVICE_INACTIVE}
            </span>
            <button type="button" class="action-btn ${service.active ? 'stop' : 'start'}"
                    data-action="${service.active ? 'stop' : 'start'}" 
                    data-service-name="${escapeHtml(service.name)}"
                    aria-label="${service.active ? UI_STRINGS.SERVICE_STOP : UI_STRINGS.SERVICE_START} ${escapeHtml(service.name)}">
              ${service.active ? UI_STRINGS.SERVICE_STOP : UI_STRINGS.SERVICE_START}
            </button>
          </div>
        </div>
      </div>
    `;
    }).join('');

    if (!updateHtml(container, html)) return;

    this.setupSmartTooltips();
    });
  }

  setupSmartTooltips() {
    this.tooltipAbort?.abort();
    this.tooltipAbort = new AbortController();
    const { signal } = this.tooltipAbort;

    // Get user preference for tooltip behavior (default: smart positioning)
    const smartPositioning = storageGet('tooltipSmartPositioning', 'true') !== 'false';
    const overlayMode = storageGet('tooltipOverlayMode', 'false') === 'true';

    // Store references to all tooltips
    this.tooltips = {};
    document.querySelectorAll('.service-tooltip').forEach(tooltip => {
      const serviceName = tooltip.dataset.tooltipFor;
      this.tooltips[serviceName] = tooltip;
    });

    // Add hover listeners to service items
    document.querySelectorAll('.service-item').forEach(item => {
      const serviceName = item.dataset.serviceName;
      const tooltip = this.tooltips[serviceName];
      if (!tooltip) return;

      let tooltipTimeout = null;
      const clearTooltipTimeout = () => {
        if (tooltipTimeout !== null) {
          clearTimeout(tooltipTimeout);
          tooltipTimeout = null;
        }
      };

      item.addEventListener('mouseenter', () => {
        clearTooltipTimeout();
        tooltipTimeout = setTimeout(() => {
          tooltipTimeout = null;
          if (smartPositioning) {
            this.positionTooltipSmart(item, tooltip, overlayMode);
          } else {
            tooltip.classList.add('bottom', 'visible');
            tooltip.classList.remove('top', 'smart-overlay');
          }
        }, 300);
      }, { signal });

      item.addEventListener('mouseleave', () => {
        clearTooltipTimeout();
        tooltip.classList.remove('visible', 'bottom', 'top', 'smart-overlay');
      }, { signal });
    });

    // Add settings to appearance manager if available
    if (this.appearance && this.appearance.addSetting) {
      this.appearance.addSetting({
        id: 'tooltipSmartPositioning',
        type: 'toggle',
        label: 'Smart Tooltip Positioning',
        description: 'Automatically flip tooltips when near screen edges',
        defaultValue: true,
        onChange: (value) => {
          storageSet('tooltipSmartPositioning', String(value));
          // Re-apply tooltips with new setting
          document.querySelectorAll('.service-tooltip.visible').forEach(t => {
            t.classList.remove('visible');
          });
        }
      });

      this.appearance.addSetting({
        id: 'tooltipOverlayMode',
        type: 'toggle',
        label: 'Overlay Mode',
        description: 'Show tooltips on top of all content when near edges',
        defaultValue: false,
        onChange: (value) => {
          storageSet('tooltipOverlayMode', String(value));
        }
      });
    }
  }

  positionTooltipSmart(item, tooltip, overlayMode) {
    const itemRect = item.getBoundingClientRect();
    for (const property of ['width', 'left', 'top', 'bottom', 'max-height', 'overflow-y']) {
      tooltip.style.removeProperty(property);
    }
    const tooltipRect = tooltip.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    // Calculate available space
    const spaceAbove = itemRect.top;
    const spaceBelow = viewportHeight - itemRect.bottom;

    // Determine best position
    let position = 'bottom'; // default
    let useOverlay = false;

    // Check if tooltip would go off-screen at bottom
    if (spaceBelow < tooltipRect.height && spaceAbove >= tooltipRect.height) {
      position = 'top';
    } else if (spaceBelow < tooltipRect.height && spaceAbove < tooltipRect.height) {
      // Not enough space above or below - use overlay or adjust width
      if (overlayMode) {
        useOverlay = true;
        position = spaceAbove > spaceBelow ? 'top' : 'bottom';
      } else {
        // Reduce tooltip width to fit
        tooltip.style.maxWidth = `${itemRect.width}px`;
        position = spaceAbove > spaceBelow ? 'top' : 'bottom';
      }
    }

    // Check horizontal space
    if (tooltipRect.width > viewportWidth * 0.8) {
      tooltip.style.maxWidth = `${Math.min(itemRect.width, viewportWidth * 0.8)}px`;
    }

    // Apply positioning
    tooltip.classList.remove('bottom', 'top', 'smart-overlay');
    
    if (useOverlay) {
      tooltip.classList.add('smart-overlay');
      // Fixed-position overlays use viewport coordinates. Clamp the left edge
      // after centering so a wide tooltip cannot escape either side.
      const centerX = itemRect.left + itemRect.width / 2;
      const width = Math.min(tooltipRect.width || 400, viewportWidth - 16);
      const left = Math.min(viewportWidth - width - 8, Math.max(8, centerX - width / 2));
      const height = Math.min(tooltipRect.height, viewportHeight - 16);
      const top = position === 'top'
        ? Math.max(8, itemRect.top - height - 10)
        : Math.min(viewportHeight - height - 8, itemRect.bottom + 10);
      tooltip.style.width = `${width}px`;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${Math.max(8, top)}px`;
      tooltip.style.maxHeight = `${height}px`;
      tooltip.style.overflowY = 'auto';
    } else {
      tooltip.classList.add(position);
    }

    tooltip.classList.add('visible');
  }

  ensureServiceDetailPanel() {
    if (this.serviceDetailBound) return;
    if (!document.getElementById('service-detail-panel')) {
      const panel = document.createElement('div');
      panel.id = 'service-detail-panel';
      panel.className = 'service-detail-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.setAttribute('aria-labelledby', 'service-detail-title');
      panel.setAttribute('aria-describedby', 'service-detail-content');
      panel.setAttribute('aria-hidden', 'true');
      panel.inert = true;
      panel.tabIndex = -1;
      panel.innerHTML = `
        <div class="service-detail-header">
          <h3 class="service-detail-title" id="service-detail-title">${t('serviceDetails')}</h3>
          <button type="button" class="service-detail-close" id="close-service-detail" aria-label="${t('close')}">×</button>
        </div>
        <div class="service-detail-content" id="service-detail-content"></div>
      `;
      document.body.appendChild(panel);
    }

    const { signal } = this.listeners;
    document.getElementById('close-service-detail')?.addEventListener('click', () => this.closeServiceDetails(), { signal });
    document.getElementById('service-detail-panel')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeServiceDetails();
    }, { signal });
    this.serviceDetailBound = true;
  }

  showServiceDetails(serviceName) {
    const service = this.services.find(s => s.name === serviceName);
    if (!service) return;

    const serviceInfo = SAFE_SERVICES[serviceName] || {};
    const panel = document.getElementById('service-detail-panel');
    const content = document.getElementById('service-detail-content');

    // Fedora-specific usage information
    const fedoraUsage = this.getFedoraUsageInfo(serviceName);
    
    updateHtml(content, `
      <div class="service-detail-section">
        <h4>📋 Overview</h4>
        <p><strong>${escapeHtml(serviceName)}</strong> ${serviceInfo.what || ''}</p>
        ${service.description ? `<p>${escapeHtml(service.description)}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🎯 Impact & Safety</h4>
        <p><strong>Impact:</strong> <span class="impact-indicator impact-${(serviceInfo.impact || 'unknown').toLowerCase()}">${serviceInfo.impact || 'Unknown'} Impact</span></p>
        <p><strong>Power Usage:</strong> ${serviceInfo.power || 'Not specified'}</p>
        <p><strong>Safety:</strong> ${service.safe !== false ? '✅ Safe to modify' : '⚠️ Use with caution'}</p>
        ${service.safe === false ? `<p class="caution-text">${serviceInfo.what || 'This service may conflict with other power management tools or reduce system security.'}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🐧 Fedora/Linux Specific Information</h4>
        ${fedoraUsage}
        <p><strong>Service Type:</strong> systemd service (${serviceName}.service)</p>
        <p><strong>Default State:</strong> ${service.active ? 'Enabled & Active' : 'Disabled or Inactive'}</p>
      </div>

      <div class="service-detail-section">
        <h4>💡 Common Usage Scenarios</h4>
        <ul>
          ${this.getUsageScenarios(serviceName).map(scenario => `<li>${scenario}</li>`).join('')}
        </ul>
      </div>

      <div class="service-detail-section">
        <h4>🔧 Management Commands</h4>
        <div class="usage-example">
          # Check status<br>
          systemctl status ${serviceName}.service<br><br>
          # Stop service<br>
          sudo systemctl stop ${serviceName}.service<br><br>
          # Start service  
          sudo systemctl start ${serviceName}.service<br><br>
          # Disable from startup<br>
          sudo systemctl disable ${serviceName}.service
        </div>
      </div>
    `);

    // Update title
    document.querySelector('.service-detail-title').textContent = serviceName;
    
    // Show panel and keep focus inside it until the user closes it.
    this.serviceDetailOpener = document.activeElement;
    panel.setAttribute('aria-hidden', 'false');
    panel.inert = false;
    panel.classList.add('visible');
    this.releaseServiceDetailFocus?.();
    this.releaseServiceDetailFocus = trapFocus(panel, () => this.closeServiceDetails(), this.serviceDetailOpener);
    panel.querySelector('.service-detail-close')?.focus();
  }

  closeServiceDetails() {
    const panel = document.getElementById('service-detail-panel');
    if (!panel?.classList.contains('visible')) return;
    panel.classList.remove('visible');
    panel.setAttribute('aria-hidden', 'true');
    panel.inert = true;
    this.releaseServiceDetailFocus?.();
    this.releaseServiceDetailFocus = null;
  }

  getFedoraUsageInfo(serviceName) {
    const info = [];
    
    switch (serviceName) {
      case 'bluetooth':
        info.push('<p><strong>Fedora Bluetooth Stack:</strong> Uses BlueZ for Bluetooth management. Safe to disable if you don\'t use Bluetooth devices.</p>');
        info.push('<p><strong>Dependencies:</strong> bluez, bluez-libs, bluez-cups</p>');
        break;
        
      case 'cups':
        info.push('<p><strong>Fedora Printing System:</strong> Common UNIX Printing System. Required for printer support.</p>');
        info.push('<p><strong>Dependencies:</strong> cups-libs, cups-filters, ghostscript</p>');
        break;
        
      case 'avahi-daemon':
        info.push('<p><strong>Fedora Zeroconf:</strong> Uses Avahi for mDNS/DNS-SD service discovery (Bonjour).</p>');
        info.push('<p><strong>Dependencies:</strong> avahi-libs, nss-mdns</p>');
        break;
        
      case 'ModemManager':
        info.push('<p><strong>Fedora Mobile Broadband:</strong> Manages WWAN modems and mobile broadband connections.</p>');
        info.push('<p><strong>Dependencies:</strong> libmbim, libqmi, Mobile Broadband Provider Info</p>');
        break;
        
      case 'irqbalance':
        info.push('<p><strong>Fedora IRQ Balancing:</strong> Distributes hardware interrupts across CPU cores for better performance.</p>');
        info.push('<p><strong>Recommended:</strong> Keep enabled on multi-core systems for optimal performance.</p>');
        break;
        
      case 'thermald':
        info.push('<p><strong>Fedora Thermal Daemon:</strong> Intel thermal monitoring and cooling daemon.</p>');
        info.push('<p><strong>Warning:</strong> Disabling may cause overheating on Intel-based laptops.</p>');
        break;
        
      case 'switcheroo-control':
        info.push('<p><strong>Fedora Hybrid Graphics:</strong> Manages switching between integrated and discrete GPUs.</p>');
        info.push('<p><strong>Note:</strong> Only relevant on laptops with hybrid GPU setups (Intel + NVIDIA/AMD).</p>');
        break;
        
      default:
        info.push('<p>Standard systemd service managed by Fedora.</p>');
        info.push('<p>Check service dependencies with: <code>systemctl list-dependencies ' + serviceName + '.service</code></p>');
    }
    
    return info.join('');
  }

  getUsageScenarios(serviceName) {
    const scenarios = [];
    
    switch (serviceName) {
      case 'bluetooth':
        scenarios.push('Wireless headphones and speakers');
        scenarios.push('Bluetooth keyboards and mice');
        scenarios.push('File transfer between devices');
        scenarios.push('Bluetooth tethering');
        break;
        
      case 'cups':
        scenarios.push('Printing documents to local printers');
        scenarios.push('Network printer discovery');
        scenarios.push('PDF generation via virtual printers');
        scenarios.push('Scanner support');
        break;
        
      case 'avahi-daemon':
        scenarios.push('Automatic printer discovery on local network');
        scenarios.push('Finding other computers for file sharing');
        scenarios.push('Chromecast and AirPlay device discovery');
        scenarios.push('Local service advertising');
        break;
        
      case 'ModemManager':
        scenarios.push('Mobile broadband (4G/5G) connections');
        scenarios.push('USB tethering from smartphones');
        scenarios.push('SMS messaging via modem');
        scenarios.push('GPS location from cellular modems');
        break;
        
      case 'irqbalance':
        scenarios.push('Balancing network interrupt load across CPU cores');
        scenarios.push('Improving I/O performance on multi-core systems');
        scenarios.push('Reducing latency in real-time applications');
        scenarios.push('Optimizing server workloads');
        break;
        
      case 'thermald':
        scenarios.push('Preventing CPU overheating on laptops');
        scenarios.push('Automatic fan control');
        scenarios.push('Thermal throttling management');
        scenarios.push('Battery life optimization through temperature control');
        break;
        
      case 'switcheroo-control':
        scenarios.push('Switching between integrated and discrete GPUs');
        scenarios.push('Power saving by using integrated GPU');
        scenarios.push('Performance boost by using discrete GPU');
        scenarios.push('Hybrid graphics power management');
        break;
        
      default:
        scenarios.push('General system service management');
        scenarios.push('Background process execution');
        scenarios.push('System resource optimization');
    }
    
    return scenarios.length > 0 ? scenarios : ['General system service'];
  }

  // The same component the monitor's Split View uses, so the two can't drift.
  renderProcesses() {
    return this.safeRender('processes', () => {
    const modes = document.getElementById('process-modes');
    updateHtml(modes, renderProcessModes(this.processView));

    const container = document.getElementById('processes-list');
    if (!container) return;
    const needle = this.processSearch.trim().toLowerCase();
    const processes = needle
      ? this.processes.filter(process => `${process.name} ${process.user || ''} ${process.pid}`.toLowerCase().includes(needle))
      : this.processes;
    updateHtml(container, processes.length === 0
      ? `<div class="loading">${escapeHtml(t('noMatchingProcesses'))}</div>`
      : renderProcessPanel(processes, this.processView));
    });
  }

  async toggleService(name, action) {
    const actionKey = `service:${name}`;
    if (!this.startAction(actionKey)) return;
    try {
      const result = action === 'stop'
        ? await window.api.stopService(name)
        : await window.api.startService(name);
      this.showNotification(
        result.success
          ? t(action === 'stop' ? 'serviceStopped' : 'serviceStarted', { service: name })
          : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('serviceActionFailed', { error: error.message }), 'error');
    } finally {
      this.finishAction(actionKey);
    }
  }

  async killProcessById(pid) {
    const actionKey = `process:${pid}`;
    if (!this.startAction(actionKey)) return;
    try {
      const result = await window.api.killProcess(pid);
      this.showNotification(
        result.success ? t('processTerminated', { pid }) : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      await this.reloadData();
      if (document.getElementById('monitor')?.classList.contains('active')) {
        await this.refreshMonitor();
      }
    } catch (error) {
      this.showNotification(t('processActionFailed', { error: error.message }), 'error');
    } finally {
      this.finishAction(actionKey);
    }
  }
}

let statsPollIntervalId = null;

async function initializeGui() {
  try {
    await i18n.init();
  } catch (error) {
    logError('Application initialization failed:', error);
    const alert = document.createElement('main');
    alert.setAttribute('role', 'alert');
    const title = document.createElement('h1');
    title.textContent = 'Performance Mode Manager could not start';
    const detail = document.createElement('p');
    detail.textContent = error.cause?.message || error.message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => window.location.reload());
    alert.append(title, detail, retry);
    document.body.replaceChildren(alert);
    retry.focus();
    return;
  }
  window.guiRenderer = new GUIRenderer();
  let statsPollInFlight = false;
  let statsPollStartedAt = 0;

  let tornDown = false;

  const pollStats = async () => {
    if (tornDown || document.hidden) return;
    if (statsPollInFlight) {
      // Recover from a hung poll so later ticks are not skipped forever.
      if (statsPollStartedAt && Date.now() - statsPollStartedAt > STATS_POLL_INTERVAL_MS * 2) {
        statsPollInFlight = false;
      } else {
        return;
      }
    }
    statsPollInFlight = true;
    statsPollStartedAt = Date.now();
    try {
      try {
        updateStatsDisplay(await recovery.run('system-stats', () => window.api.getSystemStats(), { retries: 1, timeoutMs: 4000 }));
      } catch (e) {
        logError('Failed to refresh system stats:', e);
      }
      if (!tornDown && document.getElementById('monitor')?.classList.contains('active')) {
        try {
          await window.guiRenderer?.refreshMonitor();
        } catch (e) {
          logError('Failed to refresh monitor panel:', e);
        }
      }
    } catch (e) {
      logError('Stats poll failed:', e);
    } finally {
      statsPollInFlight = false;
      statsPollStartedAt = 0;
    }
  };

  const onVisibilityChange = () => {
    if (!document.hidden && !tornDown) {
      pollStats().catch(error => logError('Visibility poll failed:', error));
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const teardown = () => {
    if (tornDown) return;
    tornDown = true;
    if (statsPollIntervalId != null) {
      clearInterval(statsPollIntervalId);
      statsPollIntervalId = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', teardown);
    window.removeEventListener('beforeunload', teardown);
    window.guiRenderer?.destroy();
    window.guiRenderer = null;
  };
  window.addEventListener('pagehide', teardown);
  window.addEventListener('beforeunload', teardown);

  pollStats().catch(error => logError('Initial stats poll failed:', error));
  statsPollIntervalId = setInterval(() => {
    pollStats().catch(error => logError('Interval stats poll failed:', error));
  }, STATS_POLL_INTERVAL_MS);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeGui, { once: true });
} else {
  initializeGui();
}

function setBar(selector, percent) {
  const el = document.querySelector(selector);
  const value = Math.min(100, Math.max(0, percent));
  if (el) {
    const width = `${value}%`;
    if (el.style.width !== width) el.style.width = width;
    const progress = el.closest('[role="progressbar"]');
    const ariaValue = String(Math.round(value));
    if (progress?.getAttribute('aria-valuenow') !== ariaValue) progress?.setAttribute('aria-valuenow', ariaValue);
  }
}

function setText(selector, text) {
  const el = document.querySelector(selector);
  if (el && el.textContent !== text) el.textContent = text;
}

function updateStatsDisplay(stats) {
  const cpu = stats?.cpu ?? 0;
  const ram = stats?.ram ?? 0;
  const gpu = stats?.gpu ?? 0;
  const power = stats?.power ?? 0;
  const temp = stats?.temp ?? 0;

  setBar('.cpu-bar', cpu);
  setText('.cpu-value', `${cpu.toFixed(0)}%`);
  setBar('.ram-bar', ram);
  setText('.ram-value', `${ram.toFixed(0)}%`);
  setBar('.gpu-bar', gpu);
  setText('.gpu-value', `${gpu.toFixed(0)}%`);

  // Power is only readable on battery-backed hardware; show n/a on desktops.
  setText('.power-value', power > 0 ? `${power.toFixed(1)}W` : 'n/a');
  setText('.temp-value', temp > 0 ? `${temp.toFixed(0)}°C` : 'n/a');
}
