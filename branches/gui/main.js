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
const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'];
for (const method of MONITOR_METHODS) {
  ipcMain.handle(method, async () => {
    try {
      return await monitor[method]();
    } catch (error) {
      logWarn(`IPC ${method} failed:`, sanitizeErrorMessage(error));
      // Stable empty fallbacks so the renderer never crashes on main-side errors.
      if (method === 'getServices' || method === 'getProcesses') return [];
      if (method === 'getSystemStats') {
        return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
      }
      return { timestamp: Date.now() };
    }
  });
}

ipcMain.handle('stopService', (event, name) => safeIpc(async () => {
  const service = asServiceName(name);
  if (!service) return ipcError('Service is not allowed');
  return tuning.stopService(service);
}));

ipcMain.handle('startService', (event, name) => safeIpc(async () => {
  const service = asServiceName(name);
  if (!service) return ipcError('Service is not allowed');
  return tuning.startService(service);
}));

ipcMain.handle('killProcess', (event, pid) => safeIpc(async () => {
  const safePid = asPid(pid);
  if (safePid == null) return ipcError('Invalid or protected PID');
  return tuning.killProcess(safePid);
}));

ipcMain.handle('getCurrentProfileKey', async () => {
  try {
    return tuning.getCurrentProfileKey();
  } catch (error) {
    logWarn('IPC getCurrentProfileKey failed:', sanitizeErrorMessage(error));
    return null;
  }
});

ipcMain.handle('applyProfile', (event, submittedProfile, profileKey) => safeIpc(async () => {
  const key = asProfileKey(profileKey);
  // Built-in profiles are resolved in the main process. The renderer may only
  // submit a profile object for Custom mode, which is still validated by the
  // tuning layer before any host mutation occurs.
  if (key && key !== 'custom') {
    const profile = PROFILES[key];
    if (!profile) return ipcError(`Unknown profile: ${key}`);
    await configSnapshots.captureState(`pre-profile:${key}`).catch(() => {});
    return tuning.applyProfile(profile, key);
  }
  const custom = asCustomProfile(submittedProfile);
  if (!custom) return ipcError('Invalid custom profile payload');
  await configSnapshots.captureState('pre-profile:custom').catch(() => {});
  return tuning.applyProfile(custom, key ?? 'custom');
}));

// Finding.suggestedFix is a plain {label, type, params} descriptor (not a
// closure), so it's already IPC-safe and needs no sanitizing before crossing
// to the renderer. Resolving a fix into an actual Tuning call happens in
// apply-fix.js, not in DiagnosisService — Diagnosis stays read-only.
ipcMain.handle('getDiagnosticFindings', async () => {
  try {
    return await diagnosis.getFindings();
  } catch (error) {
    logWarn('IPC getDiagnosticFindings failed:', sanitizeErrorMessage(error));
    return [];
  }
});

ipcMain.handle('applyDiagnosisFix', (event, findingId) => safeIpc(async () => {
  const id = asFindingId(findingId);
  if (!id) return ipcError('Invalid finding id');
  return applyDiagnosisFix(id);
}));

ipcMain.handle('getTranslations', () => TRANSLATIONS);

ipcMain.handle('getProcessPower', async () => {
  try {
    return await monitor.getProcessPower();
  } catch (error) {
    logWarn('IPC getProcessPower failed:', sanitizeErrorMessage(error));
    return [];
  }
});

ipcMain.handle('getSystemIntelligence', async () => {
  try {
    return await systemIntelligence.getSystemIntelligence({ recordSnapshot: true });
  } catch (error) {
    logWarn('IPC getSystemIntelligence failed:', sanitizeErrorMessage(error));
    return {
      timestamp: Date.now(),
      memory: null,
      boot: { available: false },
      storage: null,
      cpuThermal: null,
      network: null,
    };
  }
});

ipcMain.handle('getBootPlotSvg', () => safeIpc(() => systemIntelligence.readBootPlotSvg()));

ipcMain.handle('applyIntelligenceFix', (_event, fix) => safeIpc(async () => {
  const validated = asIntelligenceFix(fix);
  if (!validated) return ipcError('Invalid intelligence fix');
  return applyFixDescriptor(validated);
}));

ipcMain.handle('getGovernanceSnapshot', () => safeIpc(() => governance.getGovernanceSnapshot()));

ipcMain.handle('setCgroupLimits', (_event, payload) => safeIpc(async () => {
  const pid = asPid(payload?.pid);
  const limits = asCgroupLimits(payload);
  if (pid == null || !limits) return ipcError('Invalid cgroup limits');
  await configSnapshots.captureState(`pre-cgroup:${pid}`).catch(() => {});
  return cgroupLimits.applyProcessLimits(pid, limits);
}));

ipcMain.handle('removeCgroupLimits', (_event, payload) => safeIpc(async () => {
  const pid = asPid(payload?.pid);
  if (pid == null) return ipcError('Invalid pid');
  return cgroupLimits.removeProcessLimits(pid);
}));

ipcMain.handle('listConfigSnapshots', () => safeIpc(() => configSnapshots.listSnapshots()));

ipcMain.handle('rollbackConfigSnapshot', (_event, id) => safeIpc(async () => {
  const snapshotId = asSnapshotId(id);
  if (!snapshotId) return ipcError('Invalid snapshot id');
  return configSnapshots.rollbackSnapshot(snapshotId);
}));

ipcMain.handle('generateHealthReport', () => safeIpc(async () => {
  const [stats, extendedStats, findings, intelligence, governanceSnapshot, snapshots, profileKey, psiSnap] = await Promise.all([
    monitor.getSystemStats(),
    monitor.getExtendedStats(),
    diagnosis.getFindings(),
    systemIntelligence.getSystemIntelligence({ recordSnapshot: false }),
    governance.getGovernanceSnapshot(),
    configSnapshots.listSnapshots(),
    Promise.resolve(tuning.getCurrentProfileKey()),
    psiService.getPsiSnapshot({ recordHistory: false }),
  ]);
  const psiSection = buildPsiReportSection({
    system: psiSnap?.system,
    history: psiSnap?.history ?? [],
    baseline: psiSnap?.baseline,
    anomalies: psiSnap?.anomalies ?? [],
  });
  const markdown = buildHealthReportMarkdown({
    stats,
    extendedStats,
    findings,
    intelligence,
    governance: governanceSnapshot,
    snapshots,
    profileKey,
    psiSection,
  });
  return { markdown, generatedAt: Date.now() };
}));

ipcMain.handle('runBenchmark', () => safeIpc(() => benchmarkService.runQuickSuite('gui')));

ipcMain.handle('getAmdSnapshot', () => safeIpc(() => amdService.getAmdSnapshot()));

ipcMain.handle('applyRyzenadjProfile', (_event, profileId) => safeIpc(async () => {
  const id = asRyzenadjProfileId(profileId);
  if (!id) return ipcError('Invalid RyzenAdj profile');
  await configSnapshots.captureState(`pre-ryzenadj:${id}`).catch(() => {});
  return ryzenadjService.applyProfile(id, sensitiveAuth);
}));

ipcMain.handle('installRyzenadjService', (_event, profileId) => safeIpc(async () => {
  const id = asRyzenadjProfileId(profileId);
  if (!id) return ipcError('Invalid RyzenAdj profile');
  return ryzenadjService.installPersistentUnit(id, sensitiveAuth);
}));

ipcMain.handle('applyAmdGpuDpmLevel', (_event, payload) => safeIpc(async () => {
  const card = asAmdGpuCard(payload?.card);
  const level = asAmdGpuDpmLevel(payload?.level);
  if (!card || !level) return ipcError('Invalid GPU DPM request');
  return amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
}));

ipcMain.handle('getFirmwareSnapshot', () => safeIpc(() => firmwareService.getFirmwareDashboard()));

ipcMain.handle('setFirmwarePolicy', (_event, category, action) => safeIpc(async () => {
  const cat = asFirmwareCategory(category);
  const act = asFirmwarePolicyAction(action);
  if (!cat || !act) return ipcError('Invalid firmware policy');
  return firmwarePolicy.setPolicy(cat, act);
}));

ipcMain.handle('stageFirmwareUpdates', (_event, ids) => safeIpc(async () => {
  const deviceIds = asFwupdDeviceIds(ids);
  if (!deviceIds) return ipcError('Invalid device id list');
  const [{ devices }, battery, stats] = await Promise.all([
    firmwareService.getFwupdDevices(),
    platformService.getBatteryHealth(),
    monitor.getExtendedStats(),
  ]);
  const selected = devices.filter(d => deviceIds.includes(d.id));
  const onAc = stats?.battery?.status !== 'Discharging';
  const batteryPercent = battery.supplies?.[0]?.capacityPercent ?? null;
  return firmwareStaging.stageDevices(selected, { onAc, batteryPercent });
}));

ipcMain.handle('clearFirmwareStaging', () => safeIpc(() => firmwareStaging.clearQueue()));

ipcMain.handle('enableFwupdRefresh', () => safeIpc(() => firmwareService.enableRefreshTimer(sensitiveAuth)));

ipcMain.handle('captureFirmwareValidation', (_event, mode) => safeIpc(async () => {
  const label = mode === 'post' ? 'post' : 'pre';
  return firmwareValidation.captureBaseline(label);
}));

ipcMain.handle('setBatteryChargeThreshold', (_event, percent) => safeIpc(async () => {
  const threshold = asBatteryThreshold(percent);
  if (threshold == null) return ipcError('Invalid battery threshold');
  return platformService.setBatteryChargeThreshold(threshold);
}));

ipcMain.handle('applyFirmwareUpdate', (_event, deviceId) => safeIpc(async () => {
  const id = asFwupdDeviceId(deviceId);
  if (!id) return ipcError('Invalid fwupd device id');
  await configSnapshots.captureState(`pre-firmware:${id}`).catch(() => {});
  return firmwareService.applyFwupdDevice(id, sensitiveAuth);
}));

ipcMain.handle('getSystemOpsSnapshot', () => safeIpc(() => systemOps.getSystemOpsSnapshot()));

ipcMain.handle('getServiceSecurityDetail', (_event, unit) => safeIpc(async () => {
  const name = asSystemdUnit(unit);
  if (!name) return ipcError('Invalid systemd unit');
  return systemdAdmin.getServiceSecurityDetail(name);
}));

ipcMain.handle('applyHardeningOverride', (_event, unit) => safeIpc(async () => {
  const name = asSystemdUnit(unit);
  if (!name) return ipcError('Invalid systemd unit');
  await configSnapshots.captureState(`pre-hardening:${name}`).catch(() => {});
  return systemdHardening.applyOverride(name, sensitiveAuth);
}));

ipcMain.handle('migrateCronEntry', (_event, entryId) => safeIpc(async () => {
  const id = asCronEntryId(entryId);
  if (!id) return ipcError('Invalid cron entry id');
  return cronMigration.applyMigration(id, sensitiveAuth);
}));

ipcMain.handle('commitEtcConfigSnapshot', (_event, label) => safeIpc(async () => {
  const safeLabel = typeof label === 'string' && label.length <= 64 && /^[\w.-]+$/.test(label) ? label : 'manual';
  return etcConfig.commitEtcSnapshot(safeLabel, sensitiveAuth);
}));

ipcMain.handle('applyDracutOptimizedConf', () => safeIpc(async () => {
  await configSnapshots.captureState('pre-dracut-optimized').catch(() => {});
  return dracutTuning.applyOptimizedConf(sensitiveAuth);
}));

ipcMain.handle('regenerateInitramfs', () => safeIpc(() => dracutTuning.regenerateInitramfs(sensitiveAuth)));

ipcMain.handle('applySchedulerTunable', (_event, key, value) => safeIpc(async () => {
  const tunableKey = asSchedulerTunableKey(key);
  const tunableValue = asSchedulerTunableValue(value);
  if (!tunableKey || tunableValue == null) return ipcError('Invalid scheduler tunable');
  return kernelTuning.applySchedulerTunable(tunableKey, tunableValue);
}));

ipcMain.handle('runKconfigTuneStep', () => safeIpc(() => kernelTuning.runKconfigTuneStep('gui-kconfig-tune')));

ipcMain.handle('getPowertopEstimates', async () => {
  try {
    await powertop.refresh();
    return powertop.getProcessEstimates();
  } catch (error) {
    logWarn('IPC getPowertopEstimates failed:', sanitizeErrorMessage(error));
    return { available: false, byName: {} };
  }
});

ipcMain.handle('authenticateFresh', async () => {
  try {
    return await sensitiveAuth.authenticateFresh();
  } catch (error) {
    logWarn('IPC authenticateFresh failed:', sanitizeErrorMessage(error));
    return { ok: false, error: 'Authentication failed.' };
  }
});

ipcMain.handle('getKnownKernelParams', () => KNOWN_KERNEL_PARAMS);

ipcMain.handle('getCurrentCmdline', async () => {
  try {
    return await readCurrentCmdline();
  } catch (error) {
    logWarn('IPC getCurrentCmdline failed:', sanitizeErrorMessage(error));
    return { booted: '', pending: '' };
  }
});

ipcMain.handle('applyKernelParam', async (event, paramKey, value) => {
  try {
    return await applyKernelParam(String(paramKey ?? ''), value == null ? null : String(value), sensitiveAuth);
  } catch (error) {
    logWarn('IPC applyKernelParam failed:', sanitizeErrorMessage(error));
    return { success: false, stdout: '', stderr: 'Unexpected error applying kernel parameter.' };
  }
});

ipcMain.handle('getKnownDependencies', () => KNOWN_DEPENDENCIES);

ipcMain.handle('checkDependency', (_event, id) => safeIpc(async () => {
  const valid = asDependencyId(id);
  if (!valid) return { installed: false, supported: false };
  return dependencyService.checkDependency(valid);
}));

ipcMain.handle('installDependency', (_event, id) => safeIpc(async () => {
  const valid = asDependencyId(id);
  if (!valid) return ipcError('Unknown dependency');
  return dependencyService.installDependency(valid);
}));

ipcMain.handle('reinstallDependency', (_event, id) => safeIpc(async () => {
  const valid = asDependencyId(id);
  if (!valid) return ipcError('Unknown dependency');
  return dependencyService.reinstallDependency(valid);
}));

ipcMain.handle('removeDependency', (_event, id) => safeIpc(async () => {
  const valid = asDependencyId(id);
  if (!valid) return ipcError('Unknown dependency');
  return dependencyService.removeDependency(valid);
}));

ipcMain.handle('getAdvancedTuningSnapshot', (_event, workload) => safeIpc(async () => {
  const wl = asWorkload(workload) ?? unifiedConfig.getConfig().workload ?? 'desktop';
  return advancedTuning.getAdvancedTuningSnapshot({ workload: wl });
}));

ipcMain.handle('applyThpPolicy', (_event, policy) => safeIpc(async () => {
  const valid = asThpPolicy(policy);
  if (!valid) return ipcError('Invalid THP policy');
  return advancedTuning.applyThpPolicy(valid, sensitiveAuth);
}));

ipcMain.handle('applyTcpCongestion', (_event, algorithm) => safeIpc(async () => {
  const algo = asTcpCongestionAlgo(algorithm);
  if (!algo) return ipcError('Invalid congestion algorithm');
  return advancedTuning.applyTcpCongestion(algo);
}));

ipcMain.handle('applyRealtimeSched', (_event, pid, priority) => safeIpc(async () => {
  const safePid = asPid(pid);
  const pri = asRealtimePriority(priority ?? 80);
  if (safePid == null || pri == null) return ipcError('Invalid pid or priority');
  return advancedTuning.applyRealtimeSched(safePid, pri, sensitiveAuth);
}));

ipcMain.handle('getUnifiedConfig', () => safeIpc(() => unifiedConfig.getConfig()));

ipcMain.handle('setWorkload', (_event, workload) => safeIpc(async () => {
  const wl = asWorkload(workload);
  if (!wl) return ipcError('Invalid workload');
  const config = await unifiedConfig.saveConfig({ workload: wl });
  return { success: true, config };
}));

ipcMain.handle('setActiveUnifiedProfile', (_event, profileKey) => safeIpc(async () => {
  const key = asProfileKey(profileKey);
  if (!key) return ipcError('Invalid profile key');
  return unifiedConfig.setActiveProfile(key);
}));

ipcMain.handle('listUnifiedProfiles', () => safeIpc(() => unifiedConfig.listBuiltinProfiles()));

ipcMain.handle('getSystemHealthSnapshot', () => safeIpc(() => systemHealth.getSystemHealthSnapshot()));

ipcMain.handle('vacuumJournal', (_event, size) => safeIpc(async () => {
  const valid = asJournalVacuumSize(size ?? '500M') ?? '500M';
  return systemHealthTuning.vacuumJournal(valid, sensitiveAuth);
}));

ipcMain.handle('setJournaldMaxUse', (_event, value) => safeIpc(async () => {
  const valid = asJournalMaxUse(value);
  if (!valid) return ipcError('Invalid journal size');
  return systemHealthTuning.setJournaldMaxUse(valid, sensitiveAuth);
}));

ipcMain.handle('setUsbAutosuspend', (_event, sysfsPath, enable) => safeIpc(async () => {
  const pathValid = asUsbSysfsPath(sysfsPath);
  if (!pathValid) return ipcError('Invalid USB path');
  const result = await systemHealthTuning.setUsbAutosuspend(pathValid, !!enable, sensitiveAuth);
  return result;
}));

ipcMain.handle('purgeCoredumps', () => safeIpc(() => systemHealthTuning.purgeCoredumps(sensitiveAuth)));

ipcMain.handle('updateCoredumpConf', (_event, patch) => safeIpc(async () => {
  const valid = asCoredumpConfPatch(patch);
  if (!valid) return ipcError('Invalid coredump config');
  return systemHealthTuning.updateCoredumpConf(valid, sensitiveAuth);
}));

ipcMain.handle('installMotdScript', (_event, script) => safeIpc(async () => {
  const valid = asMotdScript(script);
  if (!valid) return ipcError('Invalid MOTD script');
  return systemHealthTuning.installMotdScript(valid, sensitiveAuth);
}));

ipcMain.handle('cleanPackageCache', (_event, category) => safeIpc(async () => {
  const valid = asPackageCacheCategory(category);
  if (!valid) return ipcError('Invalid cache category');
  return systemHealthTuning.cleanPackageCache(valid, sensitiveAuth);
}));

ipcMain.handle('applyDnsOverTls', (_event, provider) => safeIpc(async () => {
  const valid = asDnsDotProvider(provider ?? 'cloudflare');
  if (!valid) return ipcError('Invalid DoT provider');
  return systemHealthTuning.applyDnsOverTls(valid, sensitiveAuth);
}));

ipcMain.handle('getDesktopStabilitySnapshot', (_event, workload) => safeIpc(async () => {
  const wl = asWorkload(workload) ?? unifiedConfig.getConfig().workload ?? 'desktop';
  return desktopStability.getDesktopStabilitySnapshot({ workload: wl });
}));

ipcMain.handle('applyWatchdogSysctl', (_event, key, value) => safeIpc(async () => {
  const k = asWatchdogSysctlKey(key);
  const v = asKernelSysctlValue(value);
  if (!k || v == null) return ipcError('Invalid watchdog sysctl');
  return desktopStabilityTuning.applyWatchdogSysctl(k, v, sensitiveAuth);
}));

ipcMain.handle('applyPanicSysctl', (_event, key, value) => safeIpc(async () => {
  const k = asPanicSysctlKey(key);
  const v = asKernelSysctlValue(value);
  if (!k || v == null) return ipcError('Invalid panic sysctl');
  return desktopStabilityTuning.applyPanicSysctl(k, v, sensitiveAuth);
}));

ipcMain.handle('applySchedulerPreset', (_event, presetId) => safeIpc(async () => {
  const id = asSchedulerPresetId(presetId);
  if (!id) return ipcError('Invalid scheduler preset');
  return desktopStabilityTuning.applySchedulerPreset(id);
}));

ipcMain.handle('applyProcessNice', (_event, pid, nice) => safeIpc(async () => {
  const safePid = asPid(pid);
  const n = asNiceValue(nice);
  if (safePid == null || n == null) return ipcError('Invalid pid or nice');
  return desktopStabilityTuning.applyProcessNice(safePid, n, sensitiveAuth);
}));

ipcMain.handle('applyProcessIonice', (_event, pid, ioClass, level) => safeIpc(async () => {
  const safePid = asPid(pid);
  const cls = asIoniceClass(ioClass);
  const lvl = asIoniceLevel(level);
  if (safePid == null || cls == null || lvl == null) return ipcError('Invalid ionice params');
  return desktopStabilityTuning.applyProcessIonice(safePid, cls, lvl, sensitiveAuth);
}));

ipcMain.handle('applyCpulimit', (_event, pid, percent) => safeIpc(async () => {
  const safePid = asPid(pid);
  const lim = asCpulimitPercent(percent);
  if (safePid == null || lim == null) return ipcError('Invalid cpulimit params');
  return desktopStabilityTuning.applyCpulimit(safePid, lim, sensitiveAuth);
}));

ipcMain.handle('setSystemdWatchdog', (_event, runtimeSec, rebootSec) => safeIpc(async () => {
  const runtime = asWatchdogDuration(runtimeSec ?? '30s');
  const reboot = asWatchdogDuration(rebootSec ?? '10min');
  if (!runtime || !reboot) return ipcError('Invalid watchdog duration');
  return desktopStabilityTuning.setSystemdWatchdog(runtime, reboot, sensitiveAuth);
}));

ipcMain.handle('getPsiSnapshot', () => safeIpc(() => psiService.getPsiSnapshot()));

ipcMain.handle('savePsiTriggers', (_event, triggers) => safeIpc(async () => {
  const valid = asPsiTriggers(triggers);
  if (!valid) return ipcError('Invalid PSI triggers');
  return psiService.saveTriggers(valid);
}));

ipcMain.handle('updatePsiBaseline', () => safeIpc(async () => {
  const baseline = await psiService.updateBaselineFromHistory();
  return { success: true, baseline };
}));

ipcMain.handle('applyPsiRemediation', (_event, action) => safeIpc(async () => {
  const valid = asPsiRemediationAction(action);
  if (!valid) return ipcError('Invalid remediation action');
  const needsAuth = valid === 'drop_caches' || valid === 'zram_compact';
  return psiTuning.applyRemediation(valid, needsAuth ? sensitiveAuth : null);
}));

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
