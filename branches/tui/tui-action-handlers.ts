// Action handler map for the TUI registry dispatch.
// Behaviour lives here; action metadata lives in the shared registry.

// Host is intentionally loose — mixins add methods at runtime.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

function nav(host: Host, method: string): () => Promise<void> | void {
  return () => host[method]();
}

function guarded(host: Host, id: string, method: string): () => Promise<void | undefined> {
  return async () => {
    if (await host.guardDeveloperNav(id)) return host[method]();
  };
}

export function buildActionHandlers(
  host: Host,
  profileOrder: readonly string[],
): Map<string, () => Promise<void> | void> {
  return new Map<string, () => Promise<void> | void>([
    ['nav.customMode', nav(host, 'showCustomMode')],
    ['nav.services', nav(host, 'showServices')],
    ['nav.processes', nav(host, 'showProcesses')],
    ['nav.settings', nav(host, 'showSettings')],
    ['monitor.open', nav(host, 'showSystemMonitor')],
    ['nav.diagnostics', nav(host, 'showDiagnostics')],
    ['nav.timeline', nav(host, 'showTimeline')],
    ['nav.power', nav(host, 'showPower')],
    ['nav.intelligence', nav(host, 'showIntelligence')],
    ['nav.governance', nav(host, 'showGovernance')],
    ['nav.amd', nav(host, 'showAmd')],
    ['nav.firmware', nav(host, 'showFirmware')],
    ['nav.systemAdmin', nav(host, 'showSystemOps')],
    ['nav.kernelParams', guarded(host, 'nav.kernelParams', 'showKernelParams')],
    ['nav.dependencies', nav(host, 'showDependencies')],
    ['nav.health', nav(host, 'showHealth')],
    ['nav.stability', nav(host, 'showStability')],
    ['nav.memory', nav(host, 'showMemory')],
    ['nav.security', nav(host, 'showSecurity')],
    ['nav.psi', nav(host, 'showPsi')],
    ['nav.advanced', guarded(host, 'nav.advanced', 'showAdvanced')],
    ['nav.codex', guarded(host, 'nav.codex', 'showCodex')],
    ['nav.linuxDeep', guarded(host, 'nav.linuxDeep', 'showLinuxDeep')],
    ['nav.linuxV3', nav(host, 'showLinuxV3')],
    ['nav.linuxV4', guarded(host, 'nav.linuxV4', 'showLinuxV4')],
    ['nav.linuxV5', guarded(host, 'nav.linuxV5', 'showLinuxV5')],
    ['nav.linuxV6', guarded(host, 'nav.linuxV6', 'showLinuxV6')],
    ['nav.linuxV7', guarded(host, 'nav.linuxV7', 'showLinuxV7')],
    ['help.open', async () => { host.showHelp(); await host.pause(); }],
    ['palette.open', nav(host, 'openPalette')],
    ['data.refresh', nav(host, 'refreshData')],
    ['app.quit', nav(host, 'shutdown')],
    ['view.toggleDensity', nav(host, 'toggleDensity')],
    ['view.toggleLiveRedraw', nav(host, 'toggleLiveRedraw')],
    ['view.toggleScreenReader', nav(host, 'toggleScreenReader')],
    ['profile.apply.1', () => host.applyProfile(profileOrder[0])],
    ['profile.apply.2', () => host.applyProfile(profileOrder[1])],
    ['profile.apply.3', () => host.applyProfile(profileOrder[2])],
    ['profile.apply.4', () => host.applyProfile(profileOrder[3])],
    ['profile.apply.5', () => host.applyProfile(profileOrder[4])],
    ['history.open', nav(host, 'showActionHistory')],
    ['undo.last', () => host.undoLastAction?.() ?? host.showActionHistory()],
    ['redo.last', () => host.redoLastAction?.() ?? host.showActionHistory()],
    ['diff.open', nav(host, 'showSnapshotDiff')],
    ['profile.quickSwitch', nav(host, 'profileQuickSwitch')],
    ['wizard.open', nav(host, 'runFirstRunWizard')],
    ['export.session', nav(host, 'exportSessionReport')],
    ['optimization.measure', nav(host, 'optimizationMeasure')],
    ['optimization.recommend', nav(host, 'optimizationRecommend')],
    ['optimization.preview', nav(host, 'optimizationPreview')],
    ['optimization.apply', nav(host, 'optimizationApply')],
    ['optimization.verify', nav(host, 'optimizationVerify')],
    ['optimization.rollback', nav(host, 'optimizationRollback')],
    ['optimization.history', nav(host, 'optimizationHistory')],
    ['optimization.fullCycle', nav(host, 'optimizationFullCycle')],
    ['optimization.regression', nav(host, 'optimizationRegression')],
    ['optimization.bisect', nav(host, 'optimizationBisect')],
    ['optimization.providers', nav(host, 'optimizationProviders')],
    ['optimization.bootLab', nav(host, 'optimizationBootLab')],
    ['benchmark.quick', nav(host, 'benchmarkQuick')],
    ['benchmark.full', nav(host, 'benchmarkFull')],
    ['benchmark.verify', nav(host, 'benchmarkVerify')],
    ['benchmark.thermalSoak', nav(host, 'benchmarkThermalSoak')],
    ['benchmark.profileAb', nav(host, 'benchmarkProfileAb')],
    ['safety.open', nav(host, 'showSafetyMenu')],
    ['safety.rollback', nav(host, 'safetyRollback')],
    ['safety.simulate', nav(host, 'showSafetyMenu')],
    ['safety.journal', nav(host, 'safetyJournal')],
    ['automation.open', guarded(host, 'nav.automation', 'showAutomationMenu')],
    ['automation.preview', guarded(host, 'nav.automation', 'showAutomationMenu')],
    ['glossary.open', nav(host, 'showGlossary')],
    ['similarity.open', nav(host, 'showHardwareSimilarity')],
    ['playbooks.open', nav(host, 'showRecoveryPlaybooks')],
    ['clipboard.yank', () => host.yankToClipboard?.(host.lastYankText ?? '')],
  ]);
}
