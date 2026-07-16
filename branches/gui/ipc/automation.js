export function register(ipcMain, deps) {
  const {
    profilesAutomationService,
    asAutomationRule,
    asAutomationRuleId,
    asAutomationConditions,
    asAutomationEnabled,
    safeIpc,
    ipcError,
  } = deps;

  ipcMain.handle('automationGetSnapshot', () => safeIpc(() => profilesAutomationService.getSnapshot()));

  ipcMain.handle('automationListRules', () => safeIpc(async () => {
    await profilesAutomationService.load();
    return profilesAutomationService.rules.map(r => profilesAutomationService.describeRule(r));
  }));

  ipcMain.handle('automationSaveRule', (_event, rule) => safeIpc(async () => {
    const normalized = asAutomationRule(rule);
    if (!normalized) return ipcError('Invalid automation rule');
    const saved = await profilesAutomationService.upsertRule(normalized);
    return { success: true, rule: profilesAutomationService.describeRule(saved) };
  }));

  ipcMain.handle('automationRemoveRule', (_event, ruleId) => safeIpc(async () => {
    const id = asAutomationRuleId(ruleId?.id ?? ruleId);
    if (!id) return ipcError('Invalid rule id');
    return profilesAutomationService.removeRule(id);
  }));

  ipcMain.handle('automationSetEnabled', (_event, payload) => safeIpc(async () => {
    const enabled = asAutomationEnabled(payload);
    if (enabled == null) return ipcError('Invalid enabled flag');
    return profilesAutomationService.setEnabled(enabled);
  }));

  ipcMain.handle('automationResetDefaults', () => safeIpc(async () => {
    const rules = await profilesAutomationService.resetToDefaults();
    return { success: true, count: rules.length };
  }));

  ipcMain.handle('automationPreviewRule', (_event, payload) => safeIpc(async () => {
    const id = asAutomationRuleId(payload?.ruleId ?? payload?.id);
    const rule = id
      ? (await profilesAutomationService.load(), profilesAutomationService.rules.find(r => r.id === id))
      : asAutomationRule(payload?.rule ?? payload);
    if (!rule) return ipcError('Invalid rule');
    return profilesAutomationService.previewRule(rule);
  }));

  ipcMain.handle('automationPreviewAll', () => safeIpc(() => profilesAutomationService.previewAll()));

  ipcMain.handle('automationEvaluateConditions', (_event, conditions) => safeIpc(async () => {
    const normalized = asAutomationConditions({
      op: conditions?.op,
      clauses: conditions?.clauses,
      profileKey: 'balanced',
    });
    if (!normalized) return ipcError('Invalid conditions');
    return profilesAutomationService.evaluateConditions(normalized);
  }));

  ipcMain.handle('automationRestorePrevious', () => safeIpc(() => profilesAutomationService.restorePreviousProfile()));

  ipcMain.handle('automationTick', () => safeIpc(() => profilesAutomationService.tick()));
}