import { app, BrowserWindow, Menu, ipcMain, session } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import { readFileSync } from 'fs';
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { powertop } from '../shared/monitoring/powertop-service.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import { KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam } from '../shared/tuning/kernel-cmdline-service.js';
import { dependencyService, KNOWN_DEPENDENCIES } from '../shared/tuning/dependency-service.js';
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
import unifiedConfig from '../shared/tuning/unified-config-service.js';
import systemHealth from '../shared/monitoring/system-health-service.js';
import systemHealthTuning from '../shared/tuning/system-health-tuning-service.js';
import desktopStability from '../shared/monitoring/desktop-stability-service.js';
import desktopStabilityTuning from '../shared/tuning/desktop-stability-tuning-service.js';
import psiService from '../shared/monitoring/psi-service.js';
import psiTrigger from '../shared/monitoring/psi-trigger-service.js';
import psiTuning from '../shared/tuning/psi-tuning-service.js';
import { buildPsiReportSection } from '../shared/monitoring/psi-intelligence.js';
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { readJsonFileSync } from '../shared/safe-json.js';
import {
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile,
  asIntelligenceFix, asCgroupLimits, asSnapshotId,
  asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel,
  asFirmwareCategory, asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds, asBatteryThreshold,
  asSystemdUnit, asCronEntryId, asSchedulerTunableKey, asSchedulerTunableValue,
  asThpPolicy, asWorkload, asTcpCongestionAlgo, asRealtimePriority,
  asJournalVacuumSize, asJournalMaxUse, asUsbSysfsPath,
  asPackageCacheCategory, asDnsDotProvider, asCoredumpConfPatch, asMotdScript,
  asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue, asSchedulerPresetId,
  asNiceValue, asIoniceClass, asIoniceLevel, asCpulimitPercent, asWatchdogDuration,
  asPsiTriggers, asPsiRemediationAction, asDependencyId,
  safeIpc, ipcError
} from '../shared/ipc-validate.js';
import { sanitizeErrorMessage } from '../shared/safe-path.js';
import { warn as logWarn } from '../shared/log.js';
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

const deps = {
  monitor, tuning, diagnosis, powertop, sensitiveAuth,
  KNOWN_KERNEL_PARAMS, readCurrentCmdline, applyKernelParam,
  dependencyService, KNOWN_DEPENDENCIES,
  applyDiagnosisFix, applyFixDescriptor,
  systemIntelligence, governance, configSnapshots, cgroupLimits,
  benchmarkService, buildHealthReportMarkdown,
  amdService, ryzenadjService, amdGpuTuning,
  firmwareService, firmwarePolicy, firmwareStaging, firmwareValidation, platformService,
  systemOps, systemdAdmin, systemdHardening, cronMigration, etcConfig, dracutTuning,
  kernelTuning, advancedTuning, unifiedConfig, systemHealth, systemHealthTuning,
  desktopStability, desktopStabilityTuning, psiService, psiTrigger, psiTuning,
  buildPsiReportSection, PROFILES,
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile,
  asIntelligenceFix, asCgroupLimits, asSnapshotId,
  asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel,
  asFirmwareCategory, asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds, asBatteryThreshold,
  asSystemdUnit, asCronEntryId, asSchedulerTunableKey, asSchedulerTunableValue,
  asThpPolicy, asWorkload, asTcpCongestionAlgo, asRealtimePriority,
  asJournalVacuumSize, asJournalMaxUse, asUsbSysfsPath,
  asPackageCacheCategory, asDnsDotProvider, asCoredumpConfPatch, asMotdScript,
  asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue, asSchedulerPresetId,
  asNiceValue, asIoniceClass, asIoniceLevel, asCpulimitPercent, asWatchdogDuration,
  asPsiTriggers, asPsiRemediationAction, asDependencyId,
  safeIpc, ipcError,
  logWarn,
  TRANSLATIONS,
  sanitizeErrorMessage
};

const registrars = [
  registerMonitoring, registerProfile, registerDiagnosis, registerIntelligence,
  registerGovernance, registerAmd, registerFirmware, registerSystemOps,
  registerKernel, registerDependencies, registerAdvancedTuning, registerSystemHealth,
  registerDesktopStability, registerPsi, registerCore
];

for (const reg of registrars) {
  reg(ipcMain, deps);
}

let mainWindow;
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
  psiTrigger.start();
  // Reclaim limit cgroups and persistence entries left by processes that have
  // since exited, so they don't accumulate across runs.
  cgroupLimits.reclaimDeadLimits().catch(err => logWarn('cgroup reclaim failed:', err));
});

app.on('will-quit', () => {
  psiTrigger.stop();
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
