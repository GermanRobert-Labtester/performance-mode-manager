// Construct feature views for EnhancedGUI (keeps gui-renderer.ts under complexity budget).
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
import { recovery } from '../shared/error-recovery.js';
import { asRecord, textValue } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';
import type { NotificationType } from './notifications.js';

export type RendererViewsHost = {
  api: RendererApi;
  currentAuthTab: string;
  showNotification(msg: string, type?: NotificationType, opts?: unknown): void;
  killProcessById(pid: number): void | Promise<void>;
  syncProcessView(viewId: unknown, opts?: { skipMonitor?: boolean }): void;
  applyDiagnosisFix(findingId: string): void | Promise<void>;

  // assigned below
  monitor: MonitorView;
  diagnostics: DiagnosticsView;
  timeline: TimelineView;
  power: PowerView;
  sensitiveActionFlow: SensitiveActionFlow;
  kernelParams: KernelParamsView;
  dependencies: DependenciesView;
  intelligence: IntelligenceView;
  governance: GovernanceView;
  amd: AmdView;
  firmware: FirmwareView;
  psi: PsiView;
  memory: MemoryView;
  security: SecurityView;
  stability: StabilityView;
  health: HealthView;
  codex: CodexView;
  linuxDeep: LinuxDeepView;
  linuxV3: LinuxV3View;
  linuxV4: LinuxV4View;
  linuxV5: LinuxV5View;
  linuxV6: LinuxV6View;
  linuxV7: LinuxV7View;
  advanced: AdvancedView;
  systemd: SystemdView;
};

export function bootstrapRendererViews(host: RendererViewsHost): void {
    host.monitor = new MonitorView({
      getStats: () => recovery.run('extended-stats', () => host.api.getExtendedStats(), { retries: 1 }),
      getKernelEvents: (windowMs) => recovery.run('kernel-events-monitor', () => host.api.getKernelEvents(windowMs), { retries: 0 }),
      onKill: (pid) => host.killProcessById(pid),
      onProcessViewChange: (viewId) => host.syncProcessView(viewId, { skipMonitor: true })
    });
    host.diagnostics = new DiagnosticsView({
      getFindings: () => recovery.run('diagnostics', () => host.api.getDiagnosticFindings(), { retries: 1 }),
      onApplyFix: (findingId) => host.applyDiagnosisFix(findingId)
    });
    host.timeline = new TimelineView({
      getKernelEvents: (windowMs) => recovery.run('kernel-events', () => host.api.getKernelEvents(windowMs), { retries: 1 })
    });
    host.power = new PowerView({
      getProcessPower: () => recovery.run('process-power', () => host.api.getProcessPower(), { retries: 1 }),
      getPowertopEstimates: () => recovery.run('powertop-estimates', () => host.api.getPowertopEstimates(), { retries: 1 })
    });
    host.sensitiveActionFlow = new SensitiveActionFlow({
      authSession: {
        authenticate: async (opts) => {
          const result = asRecord(await host.api.authenticate({ tabId: host.currentAuthTab, ...opts }));
          return {
            ok: result?.ok === true,
            ...(textValue(result?.error, 2000) ? { error: textValue(result?.error, 2000) ?? undefined } : {}),
          };
        },
        // Gate 1 of sensitive flow should still force a password; gate 2 can soft-reuse.
      }
    });
    host.kernelParams = new KernelParamsView({
      getKnownParams: () => recovery.run('kernel-params', () => host.api.getKnownKernelParams(), { retries: 1 }),
      getCurrentCmdline: () => recovery.run('cmdline', () => host.api.getCurrentCmdline(), { retries: 1 }),
      applyKernelParam: async (key, value): Promise<SensitiveActionResult> => {
        const result = asRecord(await host.api.applyKernelParam(key, value));
        return {
          success: result?.success === true,
          ...(textValue(result?.error, 2000) ? { error: textValue(result?.error, 2000) ?? undefined } : {}),
          ...(textValue(result?.stdout, 16_384) ? { stdout: textValue(result?.stdout, 16_384) ?? undefined } : {}),
          ...(textValue(result?.stderr, 16_384) ? { stderr: textValue(result?.stderr, 16_384) ?? undefined } : {}),
        };
      },
      sensitiveActionFlow: host.sensitiveActionFlow,
      notify: (message, type) => host.showNotification(message, type)
    });
    host.dependencies = new DependenciesView({
      checkAllDependencies: () => host.api.checkAllDependencies(),
      installDependency: (id) => host.api.installDependency(id),
      reinstallDependency: (id) => host.api.reinstallDependency(id),
      removeDependency: (id) => host.api.removeDependency(id),
      notify: (message, type) => host.showNotification(message, type)
    });
    host.intelligence = new IntelligenceView({
      getSystemIntelligence: () => recovery.run('system-intelligence', () => host.api.getSystemIntelligence(), { retries: 1 }),
      getBootPlotSvg: () => host.api.getBootPlotSvg(),
      onApplyFix: (fix) => host.api.applyIntelligenceFix(fix),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.governance = new GovernanceView({
      getGovernanceSnapshot: () => recovery.run('governance', () => host.api.getGovernanceSnapshot(), { retries: 1 }),
      setCgroupLimits: (payload) => host.api.setCgroupLimits(payload),
      removeCgroupLimits: (payload) => host.api.removeCgroupLimits(payload),
      generateHealthReport: () => host.api.generateHealthReport(),
      listConfigSnapshots: () => host.api.listConfigSnapshots(),
      rollbackConfigSnapshot: (id) => host.api.rollbackConfigSnapshot(id),
      runBenchmark: () => host.api.runBenchmark(),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.amd = new AmdView({
      getAmdSnapshot: () => recovery.run('amd', () => host.api.getAmdSnapshot(), { retries: 1 }),
      applyRyzenadjProfile: (id) => host.api.applyRyzenadjProfile(id),
      installRyzenadjService: (id) => host.api.installRyzenadjService(id),
      applyAmdGpuDpmLevel: (payload) => host.api.applyAmdGpuDpmLevel(payload),
      applyKernelParam: (key, value) => host.api.applyKernelParam(key, value),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      runBenchmark: () => host.api.runBenchmark(),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.firmware = new FirmwareView({
      getFirmwareSnapshot: () => recovery.run('firmware', () => host.api.getFirmwareSnapshot(), { retries: 1 }),
      setFirmwarePolicy: (category, action) => host.api.setFirmwarePolicy(category, action),
      stageFirmwareUpdates: (ids) => host.api.stageFirmwareUpdates(ids),
      clearFirmwareStaging: () => host.api.clearFirmwareStaging(),
      enableFwupdRefresh: () => host.api.enableFwupdRefresh(),
      captureFirmwareValidation: (mode) => host.api.captureFirmwareValidation(mode),
      setBatteryChargeThreshold: (percent) => host.api.setBatteryChargeThreshold(percent),
      applyFirmwareUpdate: (id) => host.api.applyFirmwareUpdate(id),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.psi = new PsiView({
      getPsiSnapshot: () => recovery.run('psi', () => host.api.getPsiSnapshot(), { retries: 1 }),
      savePsiTriggers: (triggers) => host.api.savePsiTriggers(triggers),
      updatePsiBaseline: () => host.api.updatePsiBaseline(),
      applyPsiRemediation: (action) => host.api.applyPsiRemediation(action),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.memory = new MemoryView({
      getMemoryManagementSnapshot: () => recovery.run('memory-mgmt', () => host.api.getMemoryManagementSnapshot(), { retries: 1 }),
      applyProcessOomAdj: (pid, adj) => host.api.applyProcessOomAdj(pid, adj),
      applyOomProtection: (svc, lvl) => host.api.applyOomProtection(svc, lvl),
      applyRecommendedSwappiness: (v) => host.api.applyRecommendedSwappiness(v),
      applyMinFreeKbytes: (v) => host.api.applyMinFreeKbytes(v),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.security = new SecurityView({
      getSecuritySnapshot: () => recovery.run('security-mac', () => host.api.getSecuritySnapshot(), { retries: 1 }),
      applyRestorecon: (path) => host.api.applyRestorecon(path),
      applySetsebool: (name, val) => host.api.applySetsebool(name, val),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.stability = new StabilityView({
      getDesktopStabilitySnapshot: (wl) => recovery.run('desktop-stability', () => host.api.getDesktopStabilitySnapshot(wl), { retries: 1 }),
      applyWatchdogSysctl: (key, value) => host.api.applyWatchdogSysctl(key, value),
      applyPanicSysctl: (key, value) => host.api.applyPanicSysctl(key, value),
      applySchedulerPreset: (id) => host.api.applySchedulerPreset(id),
      applyProcessNice: (pid, nice) => host.api.applyProcessNice(pid, nice),
      applyProcessIonice: (pid, cls, lvl) => host.api.applyProcessIonice(pid, cls, lvl),
      applyCpulimit: (pid, pct) => host.api.applyCpulimit(pid, pct),
      setSystemdWatchdog: (r, b) => host.api.setSystemdWatchdog(r, b),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.health = new HealthView({
      getSystemHealthSnapshot: () => recovery.run('system-health', () => host.api.getSystemHealthSnapshot(), { retries: 1 }),
      vacuumJournal: (size) => host.api.vacuumJournal(size),
      setJournaldMaxUse: (value) => host.api.setJournaldMaxUse(value),
      setUsbAutosuspend: (p, enable) => host.api.setUsbAutosuspend(p, enable),
      purgeCoredumps: () => host.api.purgeCoredumps(),
      updateCoredumpConf: (patch) => host.api.updateCoredumpConf(patch),
      installMotdScript: (script) => host.api.installMotdScript(script),
      cleanPackageCache: (cat) => host.api.cleanPackageCache(cat),
      applyDnsOverTls: (provider) => host.api.applyDnsOverTls(provider),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.codex = new CodexView({
      getCodexSnapshot: () => recovery.run('codex', () => host.api.getCodexSnapshot(), { retries: 1 }),
      saveSysctlBaseline: () => host.api.saveSysctlBaseline(),
      runBpftraceScript: (id, sec) => host.api.runBpftraceScript(id, sec),
      checkCodexUpdates: () => host.api.checkCodexUpdates(),
      getPluginCatalog: (query) => host.api.getPluginCatalog(query),
      installPlugin: (payload) => host.api.installPlugin(payload),
      removePlugin: (id) => host.api.removePlugin(id),
      exportCommunityImpact: (optIn) => host.api.exportCommunityImpact(optIn),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.linuxDeep = new LinuxDeepView({
      getLinuxDeepSnapshot: (query) => recovery.run('linux-deep', () => host.api.getLinuxDeepSnapshot(query), { retries: 1 }),
      explainLinuxDeep: (query) => host.api.explainLinuxDeep(query),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.linuxV3 = new LinuxV3View({
      getLinuxV3Snapshot: (query) => recovery.run('linux-v3', () => host.api.getLinuxV3Snapshot(query), { retries: 1 }),
      explainLinuxV3: (query) => host.api.explainLinuxV3(query),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.linuxV4 = new LinuxV4View({
      getLinuxV4Snapshot: (query) => recovery.run('linux-v4', () => host.api.getLinuxV4Snapshot(query), { retries: 1 }),
      explainLinuxV4: (query) => host.api.explainLinuxV4(query),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.linuxV5 = new LinuxV5View({
      getLinuxV5Snapshot: (query) => recovery.run('linux-v5', () => host.api.getLinuxV5Snapshot(query), { retries: 1 }),
      explainLinuxV5: (query) => host.api.explainLinuxV5(query),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.linuxV6 = new LinuxV6View({
      getLinuxV6Snapshot: (query) => recovery.run('linux-v6', () => host.api.getLinuxV6Snapshot(query), { retries: 1 }),
      explainLinuxV6: (query) => host.api.explainLinuxV6(query),
      notify: (msg, level) => host.showNotification(msg, level),
    });
    host.linuxV7 = new LinuxV7View({
      getLinuxV7Snapshot: (query) => recovery.run('linux-v7', () => host.api.getLinuxV7Snapshot(query), { retries: 1 }),
      explainLinuxV7: (query) => host.api.explainLinuxV7(query),
      notify: (msg, level) => host.showNotification(msg, level),
    });
    host.advanced = new AdvancedView({
      getAdvancedTuningSnapshot: (workload) => recovery.run('advanced-tuning', () => host.api.getAdvancedTuningSnapshot(workload), { retries: 1 }),
      applyThpPolicy: (policy) => host.api.applyThpPolicy(policy),
      applyTcpCongestion: (algo) => host.api.applyTcpCongestion(algo),
      applyRealtimeSched: (pid, priority) => host.api.applyRealtimeSched(pid, priority),
      applyBlockReadahead: (device, kb) => host.api.applyBlockReadahead(device, kb),
      applyIntelligenceFix: (fix) => host.api.applyIntelligenceFix(fix),
      setWorkload: (wl) => host.api.setWorkload(wl),
      notify: (message, type) => host.showNotification(message, type),
    });
    host.systemd = new SystemdView({
      getSystemOpsSnapshot: () => recovery.run('systemd', () => host.api.getSystemOpsSnapshot(), { retries: 1 }),
      previewHardening: (unit) => host.api.getServiceSecurityDetail(unit),
      applyHardening: (unit) => host.api.applyHardeningOverride(unit),
      migrateCron: (id) => host.api.migrateCronEntry(id),
      commitEtcConfig: (label) => host.api.commitEtcConfigSnapshot(label),
      applyDracutOptimized: () => host.api.applyDracutOptimizedConf(),
      regenerateInitramfs: () => host.api.regenerateInitramfs(),
      applySchedulerTunable: (key, value) => host.api.applySchedulerTunable(key, value),
      runKconfigTuneStep: () => host.api.runKconfigTuneStep(),
      getServiceSecurityDetail: (unit) => host.api.getServiceSecurityDetail(unit),
      authenticateFresh: () => host.api.authenticate({ force: true, tabId: host.currentAuthTab }),
      notify: (message, type) => host.showNotification(message, type),
    });
}
