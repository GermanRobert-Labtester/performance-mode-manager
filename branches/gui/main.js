import { app, BrowserWindow, Menu, ipcMain, session, dialog, Tray, nativeImage } from 'electron';
import { createTrayManager } from './tray.js';
import { fileURLToPath } from 'url';
import path from 'path';
import fs, { readFileSync } from 'fs';
import fsPromises from 'fs/promises';
import { homedir } from 'os';
import { kdeGlobalsPath, createKdeThemeSource } from '../shared/ui/kde-theme-source.js';
import { loadUserThemes, userThemeDir } from '../shared/ui/theme-loader.js';
import monitor from '../shared/monitoring/monitor-service.js';
import { kernelEvents } from '../shared/monitoring/kernel-events-service.js';
import platformHealth from '../shared/monitoring/platform-health-service.js';
import dockerService from '../shared/monitoring/docker-service.js';
import storageCleanup from '../shared/monitoring/storage-cleanup-service.js';
import rpmHealth from '../shared/monitoring/rpm-health-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { powertop } from '../shared/monitoring/powertop-service.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import { KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam } from '../shared/tuning/kernel-cmdline-service.js';
import { dependencyService, KNOWN_DEPENDENCIES } from '../shared/tuning/dependency-service.js';
import {
  buildExportDocument, serializeExport, formatForFilename,
  parseImport, compareHardware, applyableConfig
} from '../shared/tuning/config-portability-service.js';
import { collectHardwareProfile } from '../shared/tuning/hardware-profile.js';
import { applyDiagnosisFix, applyFixDescriptor } from '../shared/apply-fix.js';
import systemIntelligence from '../shared/monitoring/system-intelligence-service.js';
import governance from '../shared/monitoring/governance-service.js';
import configSnapshots from '../shared/tuning/config-snapshot-service.js';
import cgroupLimits from '../shared/tuning/cgroup-limits-service.js';
import benchmarkService from '../shared/reporting/benchmark-service.js';
import { buildHealthReportMarkdown } from '../shared/reporting/health-report-service.js';
import amdService from '../shared/monitoring/amd-service.js';
import ryzenadjService from '../shared/tuning/ryzenadj-service.js';
import amdGpuTuning from '../shared/tuning/amd-gpu-tuning-service.js';
import firmwareService from '../shared/monitoring/firmware-service.js';
import firmwarePolicy from '../shared/tuning/firmware-policy-service.js';
import firmwareStaging from '../shared/tuning/firmware-staging-service.js';
import firmwareValidation from '../shared/monitoring/firmware-validation-service.js';
import platformService from '../shared/monitoring/platform-service.js';
import systemOps from '../shared/monitoring/system-ops-service.js';
import systemdAdmin from '../shared/monitoring/systemd-admin-service.js';
import systemdHardening from '../shared/tuning/systemd-hardening-service.js';
import cronMigration from '../shared/tuning/cron-migration-service.js';
import etcConfig from '../shared/tuning/etc-config-service.js';
import dracutTuning from '../shared/tuning/dracut-tuning-service.js';
import kernelTuning from '../shared/monitoring/kernel-tuning-service.js';
import advancedTuning from '../shared/monitoring/advanced-tuning-service.js';
import { appOptimization } from '../shared/app-optimization/app-optimization-service.js';
import unifiedConfig from '../shared/tuning/unified-config-service.js';
import systemHealth from '../shared/monitoring/system-health-service.js';
import systemHealthTuning from '../shared/tuning/system-health-tuning-service.js';
import desktopStability from '../shared/monitoring/desktop-stability-service.js';
import desktopStabilityTuning from '../shared/tuning/desktop-stability-tuning-service.js';
import psiService from '../shared/monitoring/psi-service.js';
import psiTrigger from '../shared/monitoring/psi-trigger-service.js';
import psiTuning from '../shared/tuning/psi-tuning-service.js';
import codexDiagnostics from '../shared/codex/codex-diagnostics-service.js';
import linuxSurface from '../shared/monitoring/linux-surface-service.js';
import linuxWide from '../shared/monitoring/linux-wide-service.js';
import linuxWideTuning from '../shared/tuning/linux-wide-tuning-service.js';
import { LinuxDeepService } from '../shared/linux-deep/index.js';
import { LinuxV3Service } from '../shared/linux-v3/index.js';
import { LinuxV4Service } from '../shared/linux-v4/index.js';
import { LinuxV5Service } from '../shared/linux-v5/index.js';
import { LinuxV6Service } from '../shared/linux-v6/index.js';
import { LinuxV7Service } from '../shared/linux-v7/index.js';
import registerLinuxWide from './ipc/linuxWide.js';
import registerLinuxDeep from './ipc/linuxDeep.js';
import registerLinuxV3 from './ipc/linuxV3.js';
import registerLinuxV4 from './ipc/linuxV4.js';
import registerLinuxV5 from './ipc/linuxV5.js';
import registerLinuxV6 from './ipc/linuxV6.js';
import registerLinuxV7 from './ipc/linuxV7.js';
import registerDeveloperSettings from './ipc/developerSettings.js';
import { asLinuxDeepQuery } from '../shared/ipc-validators/linuxDeep.js';
import { asLinuxV3Query } from '../shared/ipc-validators/linuxV3.js';
import { asLinuxV4Query } from '../shared/ipc-validators/linuxV4.js';
import { asLinuxV5Query } from '../shared/ipc-validators/linuxV5.js';
import { asLinuxV6Query } from '../shared/ipc-validators/linuxV6.js';
import { asLinuxV7Query } from '../shared/ipc-validators/linuxV7.js';
import {
  asOomProtectionLevel, asOomScoreAdj, asRestoreconPath, asSelinuxBoolean, asMinFreeKbytes,
} from '../shared/ipc-validators/linuxWide.js';
import { buildPsiReportSection } from '../shared/monitoring/psi-intelligence.js';
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { readJsonFileSync } from '../shared/safe-json.js';
import {
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile,
  asIntelligenceFix, asCgroupLimits, asSnapshotId,
  asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel,
  asFirmwareCategory, asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds, asBatteryThreshold,
  asSystemdUnit, asCronEntryId, asSchedulerTunableKey, asSchedulerTunableValue,
  asThpPolicy, asWorkload, asTcpCongestionAlgo, asRealtimePriority, asReadaheadKb,
  asJournalVacuumSize, asJournalMaxUse, asUsbSysfsPath,
  asPackageCacheCategory, asDnsDotProvider, asCoredumpConfPatch, asMotdScript,
  asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue, asSchedulerPresetId,
  asNiceValue, asIoniceClass, asIoniceLevel, asCpulimitPercent, asWatchdogDuration,
  asPsiTriggers, asPsiRemediationAction, asDependencyId,
  asExportFormat, asExportConfig, asBpftraceScriptId, asPluginId, asPluginInstallPayload,
  asKdeTheme, asUserThemes, asSessionExportFormat,
  asOptimizationFix, asBisectWindow,
  asAppOptimisationRule, asAppOptimisationRuleId, asSystemdServiceUnit,
  safeIpc, ipcError,
  asWindowMs, asDockerContainerId, asCleanupActionId,
} from '../shared/ipc-validate.js';
import { sanitizeErrorMessage } from '../shared/safe-path.js';
import { warn as logWarn } from '../shared/log.js';
import { scheduleDeferredVerificationsOnStartup } from '../shared/verification/startup-deferred.js';
import {
  DISABLED_BLINK_FEATURES,
  buildContentSecurityPolicy,
  buildSecurityResponseHeaders,
  installSessionPermissionGuards
} from './security-policy.js';

if (!app.isReady()) {
  app.commandLine.appendSwitch('disable-blink-features', DISABLED_BLINK_FEATURES);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TRANSLATIONS = Object.freeze(Object.fromEntries(['en', 'ar'].map(locale => {
  const filePath = path.join(__dirname, 'locales', `${locale}.json`);
  const catalogue = readJsonFileSync(readFileSync, filePath, {}, { label: `locale:${locale}` });
  return [locale, catalogue && typeof catalogue === 'object' ? catalogue : {}];
})));

const REQUIRED_WEB_PREFS = Object.freeze({
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true
});

function assertSecureWebPreferences(prefs) {
  for (const [key, expected] of Object.entries(REQUIRED_WEB_PREFS)) {
    if (prefs?.[key] !== expected) {
      throw new Error(`Insecure BrowserWindow webPreferences.${key}: expected ${expected}, got ${prefs?.[key]}`);
    }
  }
  if (!prefs?.preload || typeof prefs.preload !== 'string') {
    throw new Error('BrowserWindow must use a preload script with contextIsolation');
  }
}

// --- IPC: read-only monitoring (no args) --------------------------------------

// Finding.suggestedFix is a plain {label, type, params} descriptor (not a
// closure), so it's already IPC-safe and needs no sanitizing before crossing
// to the renderer. Resolving a fix into an actual Tuning call happens in
// apply-fix.js, not in DiagnosisService — Diagnosis stays read-only.


import { register as registerMonitoring } from './ipc/monitoring.js';
import { register as registerProfile } from './ipc/profile.js';
import { register as registerDiagnosis } from './ipc/diagnosis.js';
import { register as registerIntelligence } from './ipc/intelligence.js';
import { register as registerGovernance } from './ipc/governance.js';
import { register as registerAmd } from './ipc/amd.js';
import { register as registerFirmware } from './ipc/firmware.js';
import { register as registerSystemOps } from './ipc/systemOps.js';
import { register as registerKernel } from './ipc/kernel.js';
import { register as registerDependencies } from './ipc/dependencies.js';
import { register as registerAdvancedTuning } from './ipc/advancedTuning.js';
import { register as registerSystemHealth } from './ipc/systemHealth.js';
import { register as registerDesktopStability } from './ipc/desktopStability.js';
import { register as registerPsi } from './ipc/psi.js';
import { register as registerCore } from './ipc/core.js';
import { register as registerConfig } from './ipc/config.js';
import { register as registerCodex } from './ipc/codex.js';
import { register as registerTheme } from './ipc/theme.js';
import { register as registerQol } from './ipc/qol.js';
import { register as registerOptimizationLoop } from './ipc/optimizationLoop.js';
import { register as registerBenchmarking } from './ipc/benchmarking.js';
import { register as registerSafety } from './ipc/safety.js';
import { register as registerAutomation } from './ipc/automation.js';
import optimizationLoop from '../shared/optimization-loop/optimization-loop-service.js';
import safetyService from '../shared/safety/safety-service.js';
import profilesAutomationService from '../shared/profiles-automation/profiles-automation-service.js';
import { asBenchmarkSuiteOptions, asProfileAbOptions } from '../shared/ipc-validators/benchmarking.js';
import {
  asSafetyTransactionPayload, asTransactionId, asTimedProfilePayload,
} from '../shared/ipc-validators/safety.js';
import {
  asAutomationRuleId, asAutomationRule, asAutomationConditions, asAutomationEnabled,
} from '../shared/ipc-validators/automation.js';
import { register as registerSearch } from './ipc/search.js';
import { createDesktopNotifier } from './desktop-notify.js';
import { register as registerNotify } from './ipc/notify.js';
import { getDefaultSearchIndex } from '../shared/ui/search-providers.js';
import { asSearchQuery } from '../shared/ipc-validators/search.js';
import { register as registerAppOptimization } from './ipc/appOptimization.js';
import { exportSession } from '../shared/qol/session-export.js';
import undoService from '../shared/qol/undo-service.js';

// KDE colour-scheme sync. The renderer is sandboxed and has no fs, so main
// owns the file and pushes settled palettes across.
const kdeThemeSource = createKdeThemeSource({
  fs,
  fsPromises,
  filePath: kdeGlobalsPath({ env: process.env, home: homedir() }),
  logWarn,
  onChange: (theme) => {
    const safe = asKdeTheme(theme);
    if (!safe) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('kde-theme-changed', safe);
    }
  }
});

const linuxDeep = new LinuxDeepService();
const linuxV3 = new LinuxV3Service();
const linuxV4 = new LinuxV4Service();
const linuxV5 = new LinuxV5Service();
const linuxV6 = new LinuxV6Service();
const linuxV7 = new LinuxV7Service();

const deps = {
  monitor, tuning, diagnosis, powertop, sensitiveAuth,
  kernelEvents, platformHealth, dockerService, storageCleanup, rpmHealth,
  asWindowMs, asDockerContainerId, asCleanupActionId,
  KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam,
  dependencyService, KNOWN_DEPENDENCIES,
  applyDiagnosisFix, applyFixDescriptor,
  systemIntelligence, governance, configSnapshots, cgroupLimits,
  benchmarkService, buildHealthReportMarkdown,
  amdService, ryzenadjService, amdGpuTuning,
  firmwareService, firmwarePolicy, firmwareStaging, firmwareValidation, platformService,
  systemOps, systemdAdmin, systemdHardening, cronMigration, etcConfig, dracutTuning,
  kernelTuning, advancedTuning, unifiedConfig, systemHealth, systemHealthTuning,
  appOptimization,
  desktopStability, desktopStabilityTuning, psiService, psiTrigger, psiTuning,
  codexDiagnostics, linuxSurface, linuxWide, linuxWideTuning, linuxDeep, linuxV3, linuxV4, linuxV5, linuxV6, linuxV7, buildPsiReportSection, PROFILES,
  asLinuxDeepQuery, asLinuxV3Query, asLinuxV4Query, asLinuxV5Query, asLinuxV6Query, asLinuxV7Query,
  asOomProtectionLevel, asOomScoreAdj, asRestoreconPath, asSelinuxBoolean, asMinFreeKbytes,
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile,
  asIntelligenceFix, asCgroupLimits, asSnapshotId,
  asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel,
  asFirmwareCategory, asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds, asBatteryThreshold,
  asSystemdUnit, asCronEntryId, asSchedulerTunableKey, asSchedulerTunableValue,
  asThpPolicy, asWorkload, asTcpCongestionAlgo, asRealtimePriority, asReadaheadKb,
  asJournalVacuumSize, asJournalMaxUse, asUsbSysfsPath,
  asPackageCacheCategory, asDnsDotProvider, asCoredumpConfPatch, asMotdScript,
  asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue, asSchedulerPresetId,
  asNiceValue, asIoniceClass, asIoniceLevel, asCpulimitPercent, asWatchdogDuration,
  asPsiTriggers, asPsiRemediationAction, asDependencyId,
  asExportFormat, asExportConfig, asBpftraceScriptId, asPluginId, asPluginInstallPayload,
  asKdeTheme, asUserThemes, asSessionExportFormat,
  asOptimizationFix, asBisectWindow,
  asAppOptimisationRule, asAppOptimisationRuleId, asSystemdServiceUnit,
  exportSession, undoService, optimizationLoop, safetyService, profilesAutomationService,
  asBenchmarkSuiteOptions, asProfileAbOptions,
  asSafetyTransactionPayload, asTransactionId, asTimedProfilePayload,
  asAutomationRuleId, asAutomationRule, asAutomationConditions, asAutomationEnabled,
  readKdeTheme: () => kdeThemeSource.read(),
  // No reservedKeys here: the built-in roster is THEME_META, which lives in
  // the renderer. Main loads and validates; the renderer refuses any user
  // theme that collides with a built-in when it merges. Pulling appearance.js
  // into the main process just to borrow its key list would drag renderer
  // modules across the boundary for a lookup table.
  readUserThemes: () => loadUserThemes({
    fsPromises,
    directory: userThemeDir({ env: process.env, home: homedir() }),
    logWarn
  }),
  dialog, BrowserWindow, fsPromises, app,
  buildExportDocument, serializeExport, formatForFilename,
  parseImport, compareHardware, applyableConfig, collectHardwareProfile,
  safeIpc, ipcError,
  logWarn,
  TRANSLATIONS,
  sanitizeErrorMessage,
  getDefaultSearchIndex,
  asSearchQuery,
  setDoNotDisturb: enabled => { doNotDisturb = enabled; }
};

const registrars = [
  registerMonitoring, registerProfile, registerDiagnosis, registerIntelligence,
  registerGovernance, registerAmd, registerFirmware, registerSystemOps,
  registerKernel, registerDependencies, registerAdvancedTuning, registerSystemHealth,
  registerDesktopStability, registerPsi, registerCore, registerConfig, registerCodex,
  registerTheme, registerQol, registerOptimizationLoop, registerBenchmarking,
  registerSafety, registerAutomation, registerAppOptimization, registerSearch, registerNotify,
  registerLinuxWide,
  registerLinuxDeep,
  registerLinuxV3,
  registerLinuxV4,
  registerLinuxV5,
  registerLinuxV6,
  registerLinuxV7,
  registerDeveloperSettings,
];

for (const reg of registrars) {
  reg(ipcMain, deps);
}

let mainWindow;
let trayManager;

// Desktop notifications. `getWindow` is a callback rather than the window
// itself because this is constructed before createWindow() runs, and the window
// is replaced on macOS-style reactivate.
const notifier = createDesktopNotifier({
  getWindow: () => mainWindow,
  isDoNotDisturb: () => doNotDisturb
});

// Mirrors the renderer's notification preference, which lives in localStorage
// where main cannot read it. Pushed over IPC on change rather than duplicated,
// so there is still one preference and this is only a cache of it.
let doNotDisturb = false;
let headersHooked = false;

function installSecurityHeaders(ses) {
  if (headersHooked) return;
  headersHooked = true;
  installSessionPermissionGuards(ses);
  const csp = buildContentSecurityPolicy();

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) };
    Object.assign(headers, buildSecurityResponseHeaders(csp));
    callback({ responseHeaders: headers });
  });
}

function createWindow() {
  const webPreferences = {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    preload: path.join(__dirname, 'preload.cjs')
  };
  // Fail closed if a future edit weakens the sandbox contract.
  assertSecureWebPreferences(webPreferences);
  installSecurityHeaders(session.defaultSession);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences,
    icon: path.join(__dirname, '../../assets/icon.png'),
    show: false
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // Runtime verification against what Electron actually applied.
  const applied = mainWindow.webContents?.getLastWebPreferences?.() ?? null;
  if (applied && typeof applied === 'object' && 'sandbox' in applied) {
    assertSecureWebPreferences({
      nodeIntegration: applied.nodeIntegration,
      contextIsolation: applied.contextIsolation,
      sandbox: applied.sandbox,
      webSecurity: applied.webSecurity !== false,
      preload: webPreferences.preload
    });
  }

  const indexPath = path.join(__dirname, 'enhanced-index.html');
  mainWindow.loadFile(indexPath);

  const menu = Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' }
      ]
    }
  ]);
  Menu.setApplicationMenu(menu);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

psiTrigger.on('trigger', (payload) => {
  const { trigger, system } = payload ?? {};
  const msg = `PSI ${trigger?.resource} ${trigger?.metric} ≥${trigger?.thresholdPct}%`;
  logWarn(msg, system?.[trigger?.resource]?.some?.avg10);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('psi-trigger-fired', {
      triggerId: trigger?.id,
      resource: trigger?.resource,
      action: trigger?.action,
      at: payload?.at,
    });
  }
  if (trigger?.action && trigger.action !== 'notify' && trigger.action !== 'snapshot') {
    const action = asPsiRemediationAction(trigger.action);
    if (!action) return;
    const needsAuth = action === 'drop_caches' || action === 'zram_compact';
    psiTuning.applyRemediation(action, needsAuth ? sensitiveAuth : null)
      .catch(err => logWarn('PSI auto-remediation failed:', err));
  }
});

app.on('ready', () => {
  createWindow();
  trayManager = createTrayManager({
    Tray,
    Menu,
    nativeImage,
    app,
    iconPath: path.join(__dirname, '../../assets/icon.png'),
    getHealth: async () => {
      const findings = await diagnosis.getFindings().catch(() => []);
      return findings.map(f => ({ level: f.severity, message: f.title ?? f.id }));
    },
    onShow: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    profiles: Object.entries(PROFILES).map(([key, profile]) => ({ key, name: profile.name })),
    onApplyProfile: (key) => {
      const profile = PROFILES[key];
      if (!profile) return;
      tuning.applyProfile(profile, key).catch(err => logWarn('Tray profile apply failed:', err));
    },
  });
  psiTrigger.start();
  kdeThemeSource.start();
  safetyService.startup()
    .then(recovery => {
      if (recovery?.recovered > 0) {
        logWarn(`Safety startup recovery: ${recovery.recovered} interrupted transaction(s) restored`);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('safety-recovery-complete', recovery);
        }
      }
    })
    .catch(err => logWarn('Safety startup recovery failed:', err));
  profilesAutomationService.startup()
    .catch(err => logWarn('Profiles automation startup failed:', err));
  // Reclaim limit cgroups and persistence entries left by processes that have
  // since exited, so they don't accumulate across runs.
  cgroupLimits.reclaimDeadLimits().catch(err => logWarn('cgroup reclaim failed:', err));
  scheduleDeferredVerificationsOnStartup({
    // Routed rather than posted directly: this used to call Notification
    // straight, which silently did nothing when there was no display — exactly
    // the case a post-reboot verification runs in.
    notify: payload => {
      const passed = payload.status === 'passed';
      notifier.notify({
        title: passed ? 'Post-reboot verification passed' : 'Post-reboot verification failed',
        body: `${payload.actionId}: ${payload.verification?.summary ?? payload.status}`,
        urgency: passed ? 'normal' : 'critical',
        actionLabel: 'View Details'
      });
    },
  });
});

app.on('will-quit', () => {
  trayManager?.destroy?.();
  psiTrigger.stop();
  kdeThemeSource.stop();
  safetyService.shutdown();
  profilesAutomationService.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
