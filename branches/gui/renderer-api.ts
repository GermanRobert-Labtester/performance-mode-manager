// Runtime-checked view of the preload bridge used by the central renderer.
//
// The preload is still CommonJS because Electron loads it directly; Sweep 4
// owns that tooling boundary. Until then, this module makes the renderer's
// dependency explicit without pretending an ambient declaration proves that
// contextBridge actually installed every method.

const INVOKE_METHOD_NAMES = [
  'applyAmdGpuDpmLevel',
  'applyBlockReadahead',
  'applyCpulimit',
  'applyDiagnosisFix',
  'applyDnsOverTls',
  'applyDracutOptimizedConf',
  'applyFirmwareUpdate',
  'applyHardeningOverride',
  'applyIntelligenceFix',
  'applyKernelParam',
  'applyMinFreeKbytes',
  'applyOomProtection',
  'applyPanicSysctl',
  'applyProcessIonice',
  'applyProcessNice',
  'applyProcessOomAdj',
  'applyProfile',
  'applyPsiRemediation',
  'applyRealtimeSched',
  'applyRecommendedSwappiness',
  'applyRestorecon',
  'applyRyzenadjProfile',
  'applySchedulerPreset',
  'applySchedulerTunable',
  'applySetsebool',
  'applyTcpCongestion',
  'applyThpPolicy',
  'applyWatchdogSysctl',
  'authenticate',
  'automationEvaluateConditions',
  'automationGetSnapshot',
  'automationListRules',
  'automationPreviewAll',
  'automationPreviewRule',
  'automationRemoveRule',
  'automationResetDefaults',
  'automationRestorePrevious',
  'automationSaveRule',
  'automationSetEnabled',
  'benchmarkRunProfileAb',
  'benchmarkRunSuite',
  'benchmarkRunThermalSoak',
  'captureFirmwareValidation',
  'checkAllDependencies',
  'checkCodexUpdates',
  'cleanPackageCache',
  'clearFirmwareStaging',
  'commitEtcConfigSnapshot',
  'enableFwupdRefresh',
  'explainLinuxDeep',
  'explainLinuxV3',
  'explainLinuxV4',
  'explainLinuxV5',
  'explainLinuxV6',
  'explainLinuxV7',
  'exportCommunityImpact',
  'exportConfig',
  'exportSession',
  'generateHealthReport',
  'getAdvancedTuningSnapshot',
  'getAmdSnapshot',
  'getBootPlotSvg',
  'getCodexSnapshot',
  'getCurrentCmdline',
  'getCurrentProfileKey',
  'getDesktopStabilitySnapshot',
  'getDeveloperSettings',
  'getDiagnosticFindings',
  'getExtendedStats',
  'getFirmwareSnapshot',
  'getGovernanceSnapshot',
  'getKernelEvents',
  'getKnownKernelParams',
  'getLinuxDeepSnapshot',
  'getLinuxV3Snapshot',
  'getLinuxV4Snapshot',
  'getLinuxV5Snapshot',
  'getLinuxV6Snapshot',
  'getLinuxV7Snapshot',
  'getMemoryManagementSnapshot',
  'getPluginCatalog',
  'getPowertopEstimates',
  'getProcessPower',
  'getProcesses',
  'getPsiSnapshot',
  'getSecuritySnapshot',
  'getServiceSecurityDetail',
  'getServices',
  'getSystemHealthSnapshot',
  'getSystemIntelligence',
  'getSystemOpsSnapshot',
  'getSystemStats',
  'globalSearch',
  'importConfig',
  'installDependency',
  'installMotdScript',
  'installPlugin',
  'installRyzenadjService',
  'killProcess',
  'listConfigSnapshots',
  'migrateCronEntry',
  'optimizationLoopBootLab',
  'optimizationLoopApply',
  'optimizationLoopBisectAdvance',
  'optimizationLoopFullCycle',
  'optimizationLoopHistory',
  'optimizationLoopMeasure',
  'optimizationLoopPreview',
  'optimizationLoopProviders',
  'optimizationLoopRecommend',
  'optimizationLoopRegression',
  'optimizationLoopRollback',
  'optimizationLoopVerify',
  'purgeCoredumps',
  'redoLastAction',
  'regenerateInitramfs',
  'reinstallDependency',
  'removeCgroupLimits',
  'removeDependency',
  'removePlugin',
  'rollbackConfigSnapshot',
  'runBenchmark',
  'runBpftraceScript',
  'runKconfigTuneStep',
  'safetyApplyTimedProfile',
  'safetyCancelTimedProfile',
  'safetyCaptureSnapshot',
  'safetyHeartbeat',
  'safetyJournalList',
  'safetyJournalVerify',
  'safetyListRollbackTargets',
  'safetyListTransactions',
  'safetyRollbackOneClick',
  'safetySimulateProfile',
  'safetyTimedProfileStatus',
  'savePsiTriggers',
  'saveSysctlBaseline',
  'setAuthContextTab',
  'setBatteryChargeThreshold',
  'setCgroupLimits',
  'setDeveloperMode',
  'setFirmwarePolicy',
  'setJournaldMaxUse',
  'setSudoCachePolicy',
  'setSystemdWatchdog',
  'setUsbAutosuspend',
  'setWorkload',
  'startService',
  'stageFirmwareUpdates',
  'stopService',
  'undoLastAction',
  'updateCoredumpConf',
  'updatePsiBaseline',
  'vacuumJournal',
] as const;

export type RendererInvokeName = (typeof INVOKE_METHOD_NAMES)[number];

type RendererInvokeApi = {
  readonly [Name in RendererInvokeName]: (...args: unknown[]) => Promise<unknown>;
};

export type RendererApi = RendererInvokeApi & {
  readonly onPsiTriggerFired: (callback: (payload: unknown) => void) => () => void;
  readonly onSafetyRecoveryComplete: (callback: (payload: unknown) => void) => () => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type BridgeFunction = (...args: unknown[]) => unknown;

function isBridgeFunction(value: unknown): value is BridgeFunction {
  return typeof value === 'function';
}

function requiredFunction(record: Record<string, unknown>, name: string): BridgeFunction {
  const candidate = record[name];
  if (!isBridgeFunction(candidate)) {
    throw new Error(`Preload bridge is missing required method ${name}`);
  }
  return candidate;
}

function bindInvoke(
  record: Record<string, unknown>,
  name: RendererInvokeName,
): (...args: unknown[]) => Promise<unknown> {
  const method = requiredFunction(record, name);
  return (...args: unknown[]): Promise<unknown> => {
    try {
      const result: unknown = Reflect.apply(method, record, args);
      return Promise.resolve(result);
    } catch (error) {
      return Promise.reject(error);
    }
  };
}

function bindSubscription(
  record: Record<string, unknown>,
  name: 'onPsiTriggerFired' | 'onSafetyRecoveryComplete',
): (callback: (payload: unknown) => void) => () => void {
  const method = requiredFunction(record, name);
  return (callback: (payload: unknown) => void): (() => void) => {
    const unsubscribe: unknown = Reflect.apply(method, record, [callback]);
    if (typeof unsubscribe !== 'function') return () => {};
    return () => { Reflect.apply(unsubscribe, undefined, []); };
  };
}

export function requireRendererApi(value: unknown = Reflect.get(window, 'api')): RendererApi {
  if (!isRecord(value)) throw new Error('Preload bridge is unavailable');

  const entries = INVOKE_METHOD_NAMES.map((name) => [name, bindInvoke(value, name)] as const);
  // Every key in the finite RendererInvokeName union was constructed above
  // after its corresponding runtime function was checked.
  const invokes = Object.fromEntries(entries) as RendererInvokeApi;
  return Object.assign(invokes, {
    onPsiTriggerFired: bindSubscription(value, 'onPsiTriggerFired'),
    onSafetyRecoveryComplete: bindSubscription(value, 'onSafetyRecoveryComplete'),
  });
}
