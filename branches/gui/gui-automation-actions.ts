// Automation rule action helpers for AutomationView.
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { isJsonObject } from '../shared/safe-json.js';
import {
  automationActionSucceeded,
  parseRulePreview,
  resultError,
  stringList,
} from './gui-automation-parse.js';
import type {
  AutomationApi,
  AutomationRule,
  AutomationSnapshot,
  AutomationViewOptions,
} from './gui-automation-parse.js';

export type AutomationActionsHost = {
  api: AutomationApi;
  notify: AutomationViewOptions['notify'];
  snapshot: AutomationSnapshot | null;
  refresh(): Promise<void>;
  collectBuilderRule(): AutomationRule | null;
};

export async function saveRule(host: AutomationActionsHost): Promise<void> {
  try {
    const rule = host.collectBuilderRule();
    if (!rule) {
      host.notify(t('automationSaveFailed'), 'error');
      return;
    }
    const result = await host.api.automationSaveRule(rule);
    if (!automationActionSucceeded(result)) {
      host.notify(resultError(result) ?? t('automationSaveFailed'), 'error');
      return;
    }
    host.notify(t('automationSaveOk'), 'success');
    await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function evaluateBuilder(host: AutomationActionsHost): Promise<void> {
  const output = document.getElementById('automation-builder-result');
  if (!output) return;
  try {
    const rule = host.collectBuilderRule();
    if (!rule) {
      output.textContent = t('automationEvaluateNoMatch');
      return;
    }
    const raw = await host.api.automationEvaluateConditions(rule.conditions);
    const result = isJsonObject(raw) && isJsonObject(raw.result) ? raw.result : null;
    const reasons = result ? stringList(result.reasons, 8) : [];
    output.textContent = result?.matched === true
      ? t('automationEvaluateMatch', { reasons: reasons.join(', ') })
      : t('automationEvaluateNoMatch');
  } catch (error) {
    output.textContent = sanitizeErrorMessage(error);
  }
}

export async function toggleEnabled(host: AutomationActionsHost): Promise<void> {
  try {
    const enabled = !host.snapshot?.enabled;
    const result = await host.api.automationSetEnabled({ enabled });
    if (!isJsonObject(result) || result.enabled !== enabled) throw new Error(resultError(result) ?? 'Automation state was not updated');
    host.notify(enabled ? t('automationEnabledMsg') : t('automationDisabledMsg'), 'info');
    await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function previewAll(host: AutomationActionsHost): Promise<void> {
  try {
    const raw = await host.api.automationPreviewAll();
    const rules = isJsonObject(raw) && Array.isArray(raw.rules) ? raw.rules.slice(0, 200) : [];
    const parsed = rules.flatMap((candidate) => {
      const preview = parseRulePreview(candidate);
      return preview ? [preview] : [];
    });
    host.notify(t('automationPreviewSummary', { firing: parsed.filter(rule => rule.wouldFire).length, total: parsed.length }), 'info');
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function previewRule(host: AutomationActionsHost, ruleId: string): Promise<void> {
  try {
    const preview = parseRulePreview(await host.api.automationPreviewRule({ ruleId }));
    if (!preview) throw new TypeError('Invalid automation preview');
    host.notify(
      preview.wouldFire
        ? t('automationRuleWouldFire', { profile: preview.action?.params.profileKey ?? '', reason: preview.reason })
        : t('automationRuleIdle', { reason: preview.reason }),
      'info',
    );
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function toggleRule(host: AutomationActionsHost, ruleId: string): Promise<void> {
  const rule = host.snapshot?.rules.find(candidate => candidate.id === ruleId);
  if (!rule) return;
  try {
    const result = await host.api.automationSaveRule({ ...rule, enabled: !rule.enabled });
    if (!automationActionSucceeded(result)) throw new Error(resultError(result) ?? 'Automation rule was not updated');
    await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function removeRule(host: AutomationActionsHost, ruleId: string): Promise<void> {
  try {
    const result = await host.api.automationRemoveRule(ruleId);
    if (!isJsonObject(result) || result.removed !== ruleId) throw new Error(resultError(result) ?? 'Automation rule was not removed');
    host.notify(t('automationRemoved'), 'info');
    await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function restorePrevious(host: AutomationActionsHost): Promise<void> {
  try {
    const result = await host.api.automationRestorePrevious();
    const success = automationActionSucceeded(result);
    host.notify(success ? t('automationRestored') : (resultError(result) ?? t('automationRestoreFailed')), success ? 'success' : 'error');
    if (success) await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}

export async function resetDefaults(host: AutomationActionsHost): Promise<void> {
  try {
    const result = await host.api.automationResetDefaults();
    if (!automationActionSucceeded(result)) throw new Error(resultError(result) ?? 'Automation defaults were not restored');
    host.notify(t('automationDefaultsRestored'), 'success');
    await host.refresh();
  } catch (error) {
    host.notify(sanitizeErrorMessage(error), 'error');
  }
}
