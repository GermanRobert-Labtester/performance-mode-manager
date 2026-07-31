import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleListRules(deps: Deps) {
  const { profilesAutomationService, safeIpc } = deps;
  return safeIpc(async () => {
    await profilesAutomationService.load();
    return profilesAutomationService.rules.map((r) => profilesAutomationService.describeRule(r as never));
  });
}

function handleSaveRule(deps: Deps, rule: unknown) {
  const { profilesAutomationService, asAutomationRule, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const normalized = asAutomationRule(rule);
    if (!normalized) return ipcError('Invalid automation rule');
    const saved = await profilesAutomationService.upsertRule(normalized);
    if (!saved) return ipcError('Automation rule could not be saved');
    return { success: true, rule: profilesAutomationService.describeRule(saved) };
  });
}

function handleRemoveRule(deps: Deps, ruleId: { id?: unknown } | unknown) {
  const { profilesAutomationService, asAutomationRuleId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const raw = ruleId && typeof ruleId === 'object' ? Reflect.get(ruleId, 'id') ?? ruleId : ruleId;
    const id = asAutomationRuleId(raw);
    if (!id) return ipcError('Invalid rule id');
    return profilesAutomationService.removeRule(id);
  });
}

function handleSetEnabled(deps: Deps, payload: unknown) {
  const { profilesAutomationService, asAutomationEnabled, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const enabled = asAutomationEnabled(payload);
    if (enabled == null) return ipcError('Invalid enabled flag');
    return profilesAutomationService.setEnabled(enabled);
  });
}

function handleResetDefaults(deps: Deps) {
  const { profilesAutomationService, safeIpc } = deps;
  return safeIpc(async () => {
    const rules = await profilesAutomationService.resetToDefaults();
    return { success: true, count: rules.length };
  });
}

function handlePreviewRule(deps: Deps, payload: { ruleId?: unknown; id?: unknown; rule?: unknown } | unknown) {
  const { profilesAutomationService, asAutomationRule, asAutomationRuleId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const row = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const id = asAutomationRuleId(row.ruleId ?? row.id);
    const rule = id
      ? (await profilesAutomationService.load(), profilesAutomationService.rules.find((r: { id?: string }) => r.id === id))
      : asAutomationRule(row.rule ?? payload);
    if (!rule) return ipcError('Invalid rule');
    return profilesAutomationService.previewRule(rule);
  });
}

function handleEvaluateConditions(deps: Deps, conditions: { op?: unknown; clauses?: unknown } | null | undefined) {
  const { profilesAutomationService, asAutomationConditions, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const normalized = asAutomationConditions({
      op: conditions?.op,
      clauses: conditions?.clauses,
      profileKey: 'balanced',
    });
    if (!normalized) return ipcError('Invalid conditions');
    return profilesAutomationService.evaluateConditions(normalized);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { profilesAutomationService, safeIpc } = deps;

  ipcMain.handle('automationGetSnapshot', () => safeIpc(() => profilesAutomationService.getSnapshot()));
  ipcMain.handle('automationListRules', () => handleListRules(deps));
  ipcMain.handle('automationSaveRule', (_event, rule) => handleSaveRule(deps, rule));
  ipcMain.handle('automationRemoveRule', (_event, ruleId) => handleRemoveRule(deps, ruleId));
  ipcMain.handle('automationSetEnabled', (_event, payload) => handleSetEnabled(deps, payload));
  ipcMain.handle('automationResetDefaults', () => handleResetDefaults(deps));
  ipcMain.handle('automationPreviewRule', (_event, payload) => handlePreviewRule(deps, payload));
  ipcMain.handle('automationPreviewAll', () => safeIpc(() => profilesAutomationService.previewAll()));
  ipcMain.handle('automationEvaluateConditions', (_event, conditions) => handleEvaluateConditions(deps, conditions));
  ipcMain.handle('automationRestorePrevious', () => safeIpc(() => profilesAutomationService.restorePreviousProfile()));
  ipcMain.handle('automationTick', () => safeIpc(() => profilesAutomationService.tick()));
};
