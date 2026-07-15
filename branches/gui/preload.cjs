const { contextBridge, ipcRenderer, webFrame } = require('electron');

const PMM_DEBUG = process.env.PMM_DEBUG === '1' || process.env.NODE_ENV === 'development';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ALLOWED_CHANNELS = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations', 'getProcessPower', 'getPowertopEstimates', 'getSystemIntelligence',
  'getBootPlotSvg', 'applyIntelligenceFix',
  'getGovernanceSnapshot', 'setCgroupLimits', 'removeCgroupLimits', 'listConfigSnapshots', 'rollbackConfigSnapshot',
  'generateHealthReport', 'runBenchmark',
  'getAmdSnapshot', 'applyRyzenadjProfile', 'installRyzenadjService', 'applyAmdGpuDpmLevel',
  'getFirmwareSnapshot', 'setFirmwarePolicy', 'stageFirmwareUpdates', 'clearFirmwareStaging',
  'enableFwupdRefresh', 'captureFirmwareValidation', 'setBatteryChargeThreshold', 'applyFirmwareUpdate',
  'getSystemOpsSnapshot', 'getServiceSecurityDetail', 'applyHardeningOverride', 'migrateCronEntry',
  'commitEtcConfigSnapshot', 'applyDracutOptimizedConf', 'regenerateInitramfs',
  'applySchedulerTunable', 'runKconfigTuneStep',
  'authenticateFresh', 'getKnownKernelParams', 'getCurrentCmdline', 'applyKernelParam',
  'getKnownDependencies', 'checkDependency', 'installDependency', 'reinstallDependency', 'removeDependency',
  'getAdvancedTuningSnapshot', 'applyThpPolicy', 'applyTcpCongestion', 'applyRealtimeSched',
  'getUnifiedConfig', 'setWorkload', 'setActiveUnifiedProfile', 'listUnifiedProfiles',
  'getSystemHealthSnapshot', 'vacuumJournal', 'setJournaldMaxUse', 'setUsbAutosuspend',
  'purgeCoredumps', 'updateCoredumpConf', 'installMotdScript', 'cleanPackageCache',
  'applyDnsOverTls',
  'getDesktopStabilitySnapshot', 'applyWatchdogSysctl', 'applyPanicSysctl',
  'applySchedulerPreset', 'applyProcessNice', 'applyProcessIonice', 'applyCpulimit',
  'setSystemdWatchdog',
  'getPsiSnapshot', 'savePsiTriggers', 'updatePsiBaseline', 'applyPsiRemediation'
]);

function invoke(channel, ...args) {
  if (!ALLOWED_CHANNELS.has(channel)) {
    return Promise.reject(new Error(`Blocked IPC channel: ${channel}`));
  }
  // Cap arity so a buggy caller cannot flood the main process with huge arg lists.
  if (args.length > 4) {
    return Promise.reject(new Error('Too many IPC arguments'));
  }
  return ipcRenderer.invoke(channel, ...args);
}

contextBridge.exposeInMainWorld('__PMM_DEBUG__', PMM_DEBUG);

contextBridge.exposeInMainWorld('api', {
  getServices: () => invoke('getServices'),
  getProcesses: () => invoke('getProcesses'),
  getSystemStats: () => invoke('getSystemStats'),
  getExtendedStats: () => invoke('getExtendedStats'),
  stopService: (name) => invoke('stopService', name),
  startService: (name) => invoke('startService', name),
  killProcess: (pid) => invoke('killProcess', pid),
  applyProfile: (profile, key) => invoke('applyProfile', profile, key),
  getCurrentProfileKey: () => invoke('getCurrentProfileKey'),
  getDiagnosticFindings: () => invoke('getDiagnosticFindings'),
  applyDiagnosisFix: (id) => invoke('applyDiagnosisFix', id),
  getTranslations: () => invoke('getTranslations'),
  getProcessPower: () => invoke('getProcessPower'),
  getPowertopEstimates: () => invoke('getPowertopEstimates'),
  getSystemIntelligence: () => invoke('getSystemIntelligence'),
  getBootPlotSvg: () => invoke('getBootPlotSvg'),
  applyIntelligenceFix: (fix) => invoke('applyIntelligenceFix', fix),
  getGovernanceSnapshot: () => invoke('getGovernanceSnapshot'),
  setCgroupLimits: (payload) => invoke('setCgroupLimits', payload),
  removeCgroupLimits: (payload) => invoke('removeCgroupLimits', payload),
  listConfigSnapshots: () => invoke('listConfigSnapshots'),
  rollbackConfigSnapshot: (id) => invoke('rollbackConfigSnapshot', id),
  generateHealthReport: () => invoke('generateHealthReport'),
  runBenchmark: () => invoke('runBenchmark'),
  getAmdSnapshot: () => invoke('getAmdSnapshot'),
  applyRyzenadjProfile: (profileId) => invoke('applyRyzenadjProfile', profileId),
  installRyzenadjService: (profileId) => invoke('installRyzenadjService', profileId),
  applyAmdGpuDpmLevel: (payload) => invoke('applyAmdGpuDpmLevel', payload),
  getFirmwareSnapshot: () => invoke('getFirmwareSnapshot'),
  setFirmwarePolicy: (category, action) => invoke('setFirmwarePolicy', category, action),
  stageFirmwareUpdates: (ids) => invoke('stageFirmwareUpdates', ids),
  clearFirmwareStaging: () => invoke('clearFirmwareStaging'),
  enableFwupdRefresh: () => invoke('enableFwupdRefresh'),
  captureFirmwareValidation: (mode) => invoke('captureFirmwareValidation', mode),
  setBatteryChargeThreshold: (percent) => invoke('setBatteryChargeThreshold', percent),
  applyFirmwareUpdate: (deviceId) => invoke('applyFirmwareUpdate', deviceId),
  getSystemOpsSnapshot: () => invoke('getSystemOpsSnapshot'),
  getServiceSecurityDetail: (unit) => invoke('getServiceSecurityDetail', unit),
  applyHardeningOverride: (unit) => invoke('applyHardeningOverride', unit),
  migrateCronEntry: (entryId) => invoke('migrateCronEntry', entryId),
  commitEtcConfigSnapshot: (label) => invoke('commitEtcConfigSnapshot', label),
  applyDracutOptimizedConf: () => invoke('applyDracutOptimizedConf'),
  regenerateInitramfs: () => invoke('regenerateInitramfs'),
  applySchedulerTunable: (key, value) => invoke('applySchedulerTunable', key, value),
  runKconfigTuneStep: () => invoke('runKconfigTuneStep'),
  authenticateFresh: () => invoke('authenticateFresh'),
  getKnownKernelParams: () => invoke('getKnownKernelParams'),
  getCurrentCmdline: () => invoke('getCurrentCmdline'),
  applyKernelParam: (key, value) => invoke('applyKernelParam', key, value),
  getKnownDependencies: () => invoke('getKnownDependencies'),
  checkDependency: (id) => invoke('checkDependency', id),
  installDependency: (id) => invoke('installDependency', id),
  reinstallDependency: (id) => invoke('reinstallDependency', id),
  removeDependency: (id) => invoke('removeDependency', id),
  getAdvancedTuningSnapshot: (workload) => invoke('getAdvancedTuningSnapshot', workload),
  applyThpPolicy: (policy) => invoke('applyThpPolicy', policy),
  applyTcpCongestion: (algorithm) => invoke('applyTcpCongestion', algorithm),
  applyRealtimeSched: (pid, priority) => invoke('applyRealtimeSched', pid, priority),
  getUnifiedConfig: () => invoke('getUnifiedConfig'),
  setWorkload: (workload) => invoke('setWorkload', workload),
  setActiveUnifiedProfile: (profileKey) => invoke('setActiveUnifiedProfile', profileKey),
  listUnifiedProfiles: () => invoke('listUnifiedProfiles'),
  getSystemHealthSnapshot: () => invoke('getSystemHealthSnapshot'),
  vacuumJournal: (size) => invoke('vacuumJournal', size),
  setJournaldMaxUse: (value) => invoke('setJournaldMaxUse', value),
  setUsbAutosuspend: (path, enable) => invoke('setUsbAutosuspend', path, enable),
  purgeCoredumps: () => invoke('purgeCoredumps'),
  updateCoredumpConf: (patch) => invoke('updateCoredumpConf', patch),
  installMotdScript: (script) => invoke('installMotdScript', script),
  cleanPackageCache: (category) => invoke('cleanPackageCache', category),
  applyDnsOverTls: (provider) => invoke('applyDnsOverTls', provider),
  getDesktopStabilitySnapshot: (workload) => invoke('getDesktopStabilitySnapshot', workload),
  applyWatchdogSysctl: (key, value) => invoke('applyWatchdogSysctl', key, value),
  applyPanicSysctl: (key, value) => invoke('applyPanicSysctl', key, value),
  applySchedulerPreset: (presetId) => invoke('applySchedulerPreset', presetId),
  applyProcessNice: (pid, nice) => invoke('applyProcessNice', pid, nice),
  applyProcessIonice: (pid, ioClass, level) => invoke('applyProcessIonice', pid, ioClass, level),
  applyCpulimit: (pid, percent) => invoke('applyCpulimit', pid, percent),
  setSystemdWatchdog: (runtimeSec, rebootSec) => invoke('setSystemdWatchdog', runtimeSec, rebootSec),
  getPsiSnapshot: () => invoke('getPsiSnapshot'),
  savePsiTriggers: (triggers) => invoke('savePsiTriggers', triggers),
  updatePsiBaseline: () => invoke('updatePsiBaseline'),
  applyPsiRemediation: (action) => invoke('applyPsiRemediation', action),
  // Zoom stays in the preload (webFrame is renderer-local state, not a
  // privileged operation) with hard clamps so bad input can't blank the UI.
  setZoomFactor: (factor) => {
    const numeric = Number(factor);
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number.isFinite(numeric) ? numeric : 1));
    webFrame.setZoomFactor(clamped);
    return clamped;
  },
  getZoomFactor: () => webFrame.getZoomFactor(),
});
