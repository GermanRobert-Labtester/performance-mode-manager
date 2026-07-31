import {
  contextBridge,
  ipcRenderer,
  webFrame,
  type IpcRendererEvent,
} from 'electron';

const PMM_DEBUG = process.env.PMM_DEBUG === '1' || process.env.NODE_ENV === 'development';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ALLOWED_CHANNELS: ReadonlySet<string> = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations', 'getProcessPower', 'getPowertopEstimates', 'getKernelEvents',
  'getPlatformHealthSnapshot', 'getStorageCleanupPlan', 'executeStorageCleanup',
  'getDockerSnapshot', 'pauseDockerContainer', 'unpauseDockerContainer', 'getRpmHealthSnapshot',
  'getSystemIntelligence',
  'getBootPlotSvg', 'applyIntelligenceFix',
  'getGovernanceSnapshot', 'setCgroupLimits', 'removeCgroupLimits', 'listConfigSnapshots', 'rollbackConfigSnapshot',
  'generateHealthReport', 'runBenchmark',
  'getAmdSnapshot', 'applyRyzenadjProfile', 'installRyzenadjService', 'applyAmdGpuDpmLevel',
  'getFirmwareSnapshot', 'setFirmwarePolicy', 'stageFirmwareUpdates', 'clearFirmwareStaging',
  'enableFwupdRefresh', 'captureFirmwareValidation', 'setBatteryChargeThreshold', 'applyFirmwareUpdate',
  'getSystemOpsSnapshot', 'getServiceSecurityDetail', 'applyHardeningOverride', 'migrateCronEntry',
  'commitEtcConfigSnapshot', 'applyDracutOptimizedConf', 'regenerateInitramfs',
  'applySchedulerTunable', 'runKconfigTuneStep',
  'authenticate', 'authenticateFresh', 'getDeveloperSettings', 'setDeveloperSettings', 'setAuthContextTab', 'setSudoCachePolicy', 'setDeveloperMode', 'getKnownKernelParams', 'getCurrentCmdline', 'applyKernelParam',
  'checkDependency', 'checkAllDependencies', 'installDependency', 'reinstallDependency', 'removeDependency',
  'exportConfig', 'importConfig',
  'getAdvancedTuningSnapshot', 'applyThpPolicy', 'applyTcpCongestion', 'applyRealtimeSched',
  'applyBlockReadahead',
  'setWorkload',
  'getSystemHealthSnapshot', 'vacuumJournal', 'setJournaldMaxUse', 'setUsbAutosuspend',
  'purgeCoredumps', 'updateCoredumpConf', 'installMotdScript', 'cleanPackageCache',
  'applyDnsOverTls',
  'getDesktopStabilitySnapshot', 'applyWatchdogSysctl', 'applyPanicSysctl',
  'applySchedulerPreset', 'applyProcessNice', 'applyProcessIonice', 'applyCpulimit',
  'setSystemdWatchdog',
  'getPsiSnapshot', 'savePsiTriggers', 'updatePsiBaseline', 'applyPsiRemediation',
  'getCodexSnapshot', 'getLinuxSurfaceSnapshot', 'getLinuxWideSnapshot',
  'getLinuxDeepSnapshot', 'explainLinuxDeep',
  'getLinuxV3Snapshot', 'explainLinuxV3',
  'getLinuxV4Snapshot', 'explainLinuxV4',
  'getLinuxV5Snapshot', 'explainLinuxV5',
  'getLinuxV6Snapshot', 'explainLinuxV6',
  'getLinuxV7Snapshot', 'explainLinuxV7',
  'getMemoryManagementSnapshot', 'getSecuritySnapshot',
  'applyOomProtection', 'applyProcessOomAdj', 'applyRestorecon', 'applySetsebool',
  'applyMinFreeKbytes', 'applyRecommendedSwappiness',
  'saveSysctlBaseline', 'runBpftraceScript', 'checkCodexUpdates', 'recordOptimisationImpact',
  'getPluginCatalog', 'installPlugin', 'removePlugin', 'exportCommunityImpact',
  'getAppOptimizationSnapshot', 'saveAppOptimizationRule', 'removeAppOptimizationRule',
  'applyAppOptimizationRule', 'mountAppOptimizationTmpfs', 'installAppOptimizationDropIn',
  'setAppOptimizationWatcher',
  'getKdeTheme', 'getUserThemes',
  'exportSession', 'undoLastAction', 'redoLastAction', 'globalSearch', 'setDoNotDisturb',
  'optimizationLoopMeasure', 'optimizationLoopRecommend', 'optimizationLoopPreview',
  'optimizationLoopApply', 'optimizationLoopVerify', 'optimizationLoopRollback',
  'optimizationLoopFullCycle', 'optimizationLoopHistory', 'optimizationLoopRegression',
  'optimizationLoopBisect', 'optimizationLoopBisectAdvance', 'optimizationLoopProviders', 'optimizationLoopBootLab',
  'benchmarkRunSuite', 'benchmarkRunProfileAb', 'benchmarkRunThermalSoak', 'benchmarkHistory', 'benchmarkCompare',
  'safetyHeartbeat', 'safetyPreviewFix', 'safetyPreviewTransaction', 'safetySimulateProfile',
  'safetyBeginTransaction', 'safetyCommitTransaction', 'safetyAbortTransaction',
  'safetyRollbackOneClick', 'safetyListRollbackTargets', 'safetyApplyTimedProfile',
  'safetyTimedProfileStatus', 'safetyCancelTimedProfile', 'safetyJournalList',
  'safetyJournalVerify', 'safetyListTransactions', 'safetyCaptureSnapshot',
  'automationGetSnapshot', 'automationListRules', 'automationSaveRule', 'automationRemoveRule',
  'automationSetEnabled', 'automationResetDefaults', 'automationPreviewRule', 'automationPreviewAll',
  'automationEvaluateConditions', 'automationRestorePrevious', 'automationTick'
]);

function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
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

type PayloadCallback = (payload: unknown) => void;

function payloadCallback(value: unknown): PayloadCallback | null {
  if (typeof value !== 'function') return null;
  return (payload: unknown): void => { Reflect.apply(value, undefined, [payload]); };
}

function asObject(value: unknown): object | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

function stringField(record: object | null, key: string): string | null {
  if (!record) return null;
  const value = Reflect.get(record, key);
  return typeof value === 'string' ? value : null;
}

function finiteNumberField(record: object | null, key: string, fallback: number): number {
  if (!record) return fallback;
  const value = Reflect.get(record, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parsePsiTriggerPayload(payload: unknown): {
  triggerId: string | null;
  resource: string | null;
  action: string | null;
  at: number;
} {
  const record = asObject(payload);
  return {
    triggerId: stringField(record, 'triggerId'),
    resource: stringField(record, 'resource'),
    action: stringField(record, 'action'),
    at: finiteNumberField(record, 'at', Date.now()),
  };
}

type PreloadMethod = (...args: unknown[]) => unknown;
const api: Record<string, PreloadMethod> = {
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
  getKernelEvents: (windowMs) => invoke('getKernelEvents', windowMs),
  getPlatformHealthSnapshot: (options) => invoke('getPlatformHealthSnapshot', options),
  getStorageCleanupPlan: () => invoke('getStorageCleanupPlan'),
  executeStorageCleanup: (actionId) => invoke('executeStorageCleanup', actionId),
  getDockerSnapshot: (workload) => invoke('getDockerSnapshot', workload),
  pauseDockerContainer: (containerId) => invoke('pauseDockerContainer', containerId),
  unpauseDockerContainer: (containerId) => invoke('unpauseDockerContainer', containerId),
  getRpmHealthSnapshot: () => invoke('getRpmHealthSnapshot'),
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
  authenticate: (options) => invoke('authenticate', options),
  authenticateFresh: () => invoke('authenticateFresh'),
  getDeveloperSettings: () => invoke('getDeveloperSettings'),
  setDeveloperSettings: (partial) => invoke('setDeveloperSettings', partial),
  setDeveloperMode: (payload) => invoke('setDeveloperMode', payload),
  setSudoCachePolicy: (payload) => invoke('setSudoCachePolicy', payload),
  setAuthContextTab: (tabId) => invoke('setAuthContextTab', tabId),
  getKnownKernelParams: () => invoke('getKnownKernelParams'),
  getCurrentCmdline: () => invoke('getCurrentCmdline'),
  applyKernelParam: (key, value) => invoke('applyKernelParam', key, value),
  checkDependency: (id) => invoke('checkDependency', id),
  checkAllDependencies: () => invoke('checkAllDependencies'),
  exportConfig: (format, config) => invoke('exportConfig', format, config),
  importConfig: () => invoke('importConfig'),
  installDependency: (id) => invoke('installDependency', id),
  reinstallDependency: (id) => invoke('reinstallDependency', id),
  removeDependency: (id) => invoke('removeDependency', id),
  getAdvancedTuningSnapshot: (workload) => invoke('getAdvancedTuningSnapshot', workload),
  applyThpPolicy: (policy) => invoke('applyThpPolicy', policy),
  applyTcpCongestion: (algorithm) => invoke('applyTcpCongestion', algorithm),
  applyRealtimeSched: (pid, priority) => invoke('applyRealtimeSched', pid, priority),
  applyBlockReadahead: (device, kb) => invoke('applyBlockReadahead', device, kb),
  setWorkload: (workload) => invoke('setWorkload', workload),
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
  getCodexSnapshot: () => invoke('getCodexSnapshot'),
  getLinuxSurfaceSnapshot: () => invoke('getLinuxSurfaceSnapshot'),
  getLinuxWideSnapshot: () => invoke('getLinuxWideSnapshot'),
  getLinuxDeepSnapshot: (query) => invoke('getLinuxDeepSnapshot', query),
  explainLinuxDeep: (query) => invoke('explainLinuxDeep', query),
  getLinuxV3Snapshot: (query) => invoke('getLinuxV3Snapshot', query),
  explainLinuxV3: (query) => invoke('explainLinuxV3', query),
  getLinuxV4Snapshot: (query) => invoke('getLinuxV4Snapshot', query),
  explainLinuxV4: (query) => invoke('explainLinuxV4', query),
  getLinuxV5Snapshot: (query) => invoke('getLinuxV5Snapshot', query),
  explainLinuxV5: (query) => invoke('explainLinuxV5', query),
  getLinuxV6Snapshot: (query) => invoke('getLinuxV6Snapshot', query),
  explainLinuxV6: (query) => invoke('explainLinuxV6', query),
  getLinuxV7Snapshot: (query) => invoke('getLinuxV7Snapshot', query),
  explainLinuxV7: (query) => invoke('explainLinuxV7', query),
  getMemoryManagementSnapshot: () => invoke('getMemoryManagementSnapshot'),
  getSecuritySnapshot: () => invoke('getSecuritySnapshot'),
  applyOomProtection: (service, level) => invoke('applyOomProtection', service, level),
  applyProcessOomAdj: (pid, scoreAdj) => invoke('applyProcessOomAdj', pid, scoreAdj),
  applyRestorecon: (path) => invoke('applyRestorecon', path),
  applySetsebool: (name, value) => invoke('applySetsebool', name, value),
  applyMinFreeKbytes: (value) => invoke('applyMinFreeKbytes', value),
  applyRecommendedSwappiness: (value) => invoke('applyRecommendedSwappiness', value),
  saveSysctlBaseline: () => invoke('saveSysctlBaseline'),
  runBpftraceScript: (scriptId, durationSec) => invoke('runBpftraceScript', scriptId, durationSec),
  checkCodexUpdates: () => invoke('checkCodexUpdates'),
  recordOptimisationImpact: (entry) => invoke('recordOptimisationImpact', entry),
  getPluginCatalog: (query) => invoke('getPluginCatalog', query),
  installPlugin: (payload) => invoke('installPlugin', payload),
  removePlugin: (pluginId) => invoke('removePlugin', pluginId),
  exportCommunityImpact: (optIn) => invoke('exportCommunityImpact', optIn),
  getAppOptimizationSnapshot: () => invoke('getAppOptimizationSnapshot'),
  saveAppOptimizationRule: (rule) => invoke('saveAppOptimizationRule', rule),
  removeAppOptimizationRule: (id) => invoke('removeAppOptimizationRule', id),
  applyAppOptimizationRule: (id, pid) => invoke('applyAppOptimizationRule', id, pid),
  mountAppOptimizationTmpfs: (id) => invoke('mountAppOptimizationTmpfs', id),
  installAppOptimizationDropIn: (id, unit) => invoke('installAppOptimizationDropIn', id, unit),
  setAppOptimizationWatcher: (enabled) => invoke('setAppOptimizationWatcher', enabled),
  getKdeTheme: () => invoke('getKdeTheme'),
  getUserThemes: () => invoke('getUserThemes'),
  exportSession: (format) => invoke('exportSession', format),
  undoLastAction: () => invoke('undoLastAction'),
  redoLastAction: () => invoke('redoLastAction'),
  globalSearch: (query) => invoke('globalSearch', query),
  setDoNotDisturb: (enabled) => invoke('setDoNotDisturb', enabled),
  optimizationLoopMeasure: () => invoke('optimizationLoopMeasure'),
  optimizationLoopRecommend: () => invoke('optimizationLoopRecommend'),
  optimizationLoopPreview: (fix) => invoke('optimizationLoopPreview', fix),
  optimizationLoopApply: (fix) => invoke('optimizationLoopApply', fix),
  optimizationLoopVerify: (sessionId) => invoke('optimizationLoopVerify', sessionId),
  optimizationLoopRollback: () => invoke('optimizationLoopRollback'),
  optimizationLoopFullCycle: (fix) => invoke('optimizationLoopFullCycle', fix),
  optimizationLoopHistory: (limit) => invoke('optimizationLoopHistory', limit),
  optimizationLoopRegression: () => invoke('optimizationLoopRegression'),
  optimizationLoopBisect: (window) => invoke('optimizationLoopBisect', window),
  optimizationLoopBisectAdvance: (payload, verdict) => invoke('optimizationLoopBisectAdvance', payload, verdict),
  optimizationLoopProviders: () => invoke('optimizationLoopProviders'),
  optimizationLoopBootLab: () => invoke('optimizationLoopBootLab'),
  benchmarkRunSuite: (options) => invoke('benchmarkRunSuite', options),
  benchmarkRunProfileAb: (options) => invoke('benchmarkRunProfileAb', options),
  benchmarkRunThermalSoak: (options) => invoke('benchmarkRunThermalSoak', options),
  benchmarkHistory: (limit) => invoke('benchmarkHistory', limit),
  benchmarkCompare: (payload) => invoke('benchmarkCompare', payload),
  safetyHeartbeat: () => invoke('safetyHeartbeat'),
  safetyPreviewFix: (fix) => invoke('safetyPreviewFix', fix),
  safetyPreviewTransaction: (payload) => invoke('safetyPreviewTransaction', payload),
  safetySimulateProfile: (profileKey) => invoke('safetySimulateProfile', profileKey),
  safetyBeginTransaction: (payload) => invoke('safetyBeginTransaction', payload),
  safetyCommitTransaction: (payload) => invoke('safetyCommitTransaction', payload),
  safetyAbortTransaction: (payload) => invoke('safetyAbortTransaction', payload),
  safetyRollbackOneClick: (payload) => invoke('safetyRollbackOneClick', payload),
  safetyListRollbackTargets: () => invoke('safetyListRollbackTargets'),
  safetyApplyTimedProfile: (payload) => invoke('safetyApplyTimedProfile', payload),
  safetyTimedProfileStatus: () => invoke('safetyTimedProfileStatus'),
  safetyCancelTimedProfile: () => invoke('safetyCancelTimedProfile'),
  safetyJournalList: (opts) => invoke('safetyJournalList', opts),
  safetyJournalVerify: () => invoke('safetyJournalVerify'),
  safetyListTransactions: (opts) => invoke('safetyListTransactions', opts),
  safetyCaptureSnapshot: (label) => invoke('safetyCaptureSnapshot', label),
  automationGetSnapshot: () => invoke('automationGetSnapshot'),
  automationListRules: () => invoke('automationListRules'),
  automationSaveRule: (rule) => invoke('automationSaveRule', rule),
  automationRemoveRule: (ruleId) => invoke('automationRemoveRule', ruleId),
  automationSetEnabled: (payload) => invoke('automationSetEnabled', payload),
  automationResetDefaults: () => invoke('automationResetDefaults'),
  automationPreviewRule: (payload) => invoke('automationPreviewRule', payload),
  automationPreviewAll: () => invoke('automationPreviewAll'),
  automationEvaluateConditions: (conditions) => invoke('automationEvaluateConditions', conditions),
  automationRestorePrevious: () => invoke('automationRestorePrevious'),
  automationTick: () => invoke('automationTick'),
  onSafetyRecoveryComplete: (candidate) => {
    const callback = payloadCallback(candidate);
    if (!callback) return () => {};
    const listener = (_event: IpcRendererEvent, payload: unknown) => callback(payload ?? {});
    ipcRenderer.on('safety-recovery-complete', listener);
    return () => ipcRenderer.removeListener('safety-recovery-complete', listener);
  },
  // Main-process push events. Only the payload fields the renderer needs are
  // forwarded — never the raw IpcRendererEvent.
  onKdeThemeChanged: (candidate) => {
    const callback = payloadCallback(candidate);
    if (!callback) return () => {};
    const listener = (_event: IpcRendererEvent, payload: unknown) => {
      // Main validates with asKdeTheme before sending; this re-shapes rather
      // than re-validates, so a malformed payload cannot reach the callback
      // as a surprise object shape.
      const record = asObject(payload);
      if (!record) return;
      const tokens = asObject(Reflect.get(record, 'tokens'));
      callback({
        dark: Reflect.get(record, 'dark') === true,
        tokens: tokens ?? {},
      });
    };
    ipcRenderer.on('kde-theme-changed', listener);
    return () => ipcRenderer.removeListener('kde-theme-changed', listener);
  },
  onPsiTriggerFired: (candidate) => {
    const callback = payloadCallback(candidate);
    if (!callback) return () => {};
    const listener = (_event: IpcRendererEvent, payload: unknown) => {
      callback(parsePsiTriggerPayload(payload));
    };
    ipcRenderer.on('psi-trigger-fired', listener);
    return () => ipcRenderer.removeListener('psi-trigger-fired', listener);
  },
  // Zoom stays in the preload (webFrame is renderer-local state, not a
  // privileged operation) with hard clamps so bad input can't blank the UI.
  setZoomFactor: (factor) => {
    const numeric = Number(factor);
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number.isFinite(numeric) ? numeric : 1));
    webFrame.setZoomFactor(clamped);
    return clamped;
  },
};

contextBridge.exposeInMainWorld('api', api);
