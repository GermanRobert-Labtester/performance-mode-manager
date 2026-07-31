// HTML render helpers for AutomationView.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import {
  PROFILE_OPTIONS,
  SIGNAL_OPTIONS,
  renderClauseSignals,
} from './gui-automation-parse.js';
import type { AutomationSnapshot, Signal } from './gui-automation-parse.js';

export function renderAutomationSnapshot(snapshot: AutomationSnapshot): string {
  const primary = snapshot.evaluationPrimary;
  const ruleRows = snapshot.rules.map((rule) => `
      <li class="automation-rule-item">
        <div class="automation-rule-head">
          <strong>${escapeHtml(rule.name)}</strong>
          <span class="status-badge">${escapeHtml(rule.enabled ? t('automationEnabled') : t('automationDisabled'))}</span>
        </div>
        <p class="hint">${escapeHtml(t('automationPriority'))}: ${rule.priority} · ${escapeHtml(rule.action.params.profileKey)}</p>
        <p class="hint"><code>${escapeHtml(renderClauseSignals(rule))}</code></p>
        <div class="automation-rule-actions">
          <button type="button" class="action-btn" data-automation-action="preview-rule" data-rule-id="${rule.id}">${escapeHtml(t('automationPreview'))}</button>
          <button type="button" class="action-btn" data-automation-action="toggle-rule" data-rule-id="${rule.id}">${escapeHtml(t('automationToggle'))}</button>
          <button type="button" class="action-btn" data-automation-action="remove-rule" data-rule-id="${rule.id}">${escapeHtml(t('automationRemove'))}</button>
        </div>
      </li>`).join('') || `<li>${escapeHtml(t('automationNoRules'))}</li>`;
  const context = snapshot.context;
  return `
      <div class="automation-grid">
        <section class="automation-card">
          <h3>${escapeHtml(t('automationStatusTitle'))}</h3>
          <p>${escapeHtml(t('automationEngine'))}: <strong>${snapshot.enabled ? t('automationOn') : t('automationOff')}</strong></p>
          <p>${escapeHtml(t('automationActiveRule'))}: <code>${escapeHtml(snapshot.activeRuleId ?? '—')}</code></p>
          <p>${escapeHtml(t('automationCurrentProfile'))}: <code>${escapeHtml(snapshot.currentProfile ?? '—')}</code></p>
          ${primary?.action ? `<p class="hint">${escapeHtml(t('automationWouldApply'))}: <strong>${escapeHtml(primary.action.params.profileKey)}</strong> (${escapeHtml(primary.reason)})</p>` : ''}
          <button type="button" class="action-btn" data-automation-action="toggle-enabled">${escapeHtml(snapshot.enabled ? t('automationDisable') : t('automationEnable'))}</button>
          <button type="button" class="action-btn" data-automation-action="restore">${escapeHtml(t('automationRestore'))}</button>
          <button type="button" class="action-btn" data-automation-action="preview-all">${escapeHtml(t('automationSimulateAll'))}</button>
          <button type="button" class="action-btn" data-automation-action="reset-defaults">${escapeHtml(t('automationResetDefaults'))}</button>
        </section>
        <section class="automation-card">
          <h3>${escapeHtml(t('automationContextTitle'))}</h3>
          <ul class="automation-kv">
            <li>${escapeHtml(t('automationCtxPower'))}: ${context.onBattery ? t('automationOnBattery') : t('automationOnAc')} ${context.batteryPercent !== null ? `(${context.batteryPercent}%)` : ''}</li>
            <li>${escapeHtml(t('automationCtxTemp'))}: ${context.cpuTempC !== null ? `${context.cpuTempC}°C` : '—'}</li>
            <li>${escapeHtml(t('automationCtxIdle'))}: ${context.idleSeconds !== null ? `${context.idleSeconds}s` : '—'}</li>
            <li>${escapeHtml(t('automationCtxScreen'))}: ${escapeHtml(context.screenState)}</li>
            <li>${escapeHtml(t('automationCtxNetwork'))}: ${escapeHtml(context.networkState)}</li>
            <li>${escapeHtml(t('automationCtxApps'))}: ${escapeHtml(context.runningApps.slice(0, 6).join(', ') || '—')}</li>
          </ul>
        </section>
        <section class="automation-card automation-card-wide">
          <h3>${escapeHtml(t('automationRulesTitle'))}</h3>
          <ul class="automation-list">${ruleRows}</ul>
          <button type="button" class="action-btn" data-automation-action="refresh">${escapeHtml(t('automationRefresh'))}</button>
        </section>
      </div>`;
}

export function renderAutomationBuilder(): string {
  const profileOptions = PROFILE_OPTIONS.map((profile) => `<option value="${profile}">${profile}</option>`).join('');
  const signalOptions = SIGNAL_OPTIONS.map((signal) => `<option value="${signal}">${signal}</option>`).join('');
  return `
      <h3>${escapeHtml(t('automationBuilderTitle'))}</h3>
      <p class="hint">${escapeHtml(t('automationBuilderHint'))}</p>
      <div class="automation-builder-form">
        <label>${escapeHtml(t('automationRuleName'))}
          <input type="text" id="automation-rule-name" maxlength="80" placeholder="Work hours + cool CPU">
        </label>
        <label>${escapeHtml(t('automationProfile'))}<select id="automation-rule-profile">${profileOptions}</select></label>
        <label>${escapeHtml(t('automationLogic'))}<select id="automation-rule-op"><option value="and">AND</option><option value="or">OR</option></select></label>
        <label class="automation-check"><input type="checkbox" id="automation-rule-restore"> ${escapeHtml(t('automationRestoreOnExit'))}</label>
        <div id="automation-clauses"></div>
        <button type="button" class="action-btn" data-builder-action="add-clause">+ ${escapeHtml(t('automationAddClause'))}</button>
        <div class="automation-builder-actions">
          <button type="button" class="action-btn" data-builder-action="evaluate">${escapeHtml(t('automationEvaluate'))}</button>
          <button type="button" class="action-btn confirm-btn" data-builder-action="save-rule">${escapeHtml(t('automationSaveRule'))}</button>
        </div>
        <p id="automation-builder-result" class="hint" aria-live="polite"></p>
      </div>
      <template id="automation-clause-template">
        <div class="automation-clause-row">
          <select data-clause-signal class="clause-signal">${signalOptions}</select>
          <span class="clause-fields"></span>
          <button type="button" class="action-btn" data-builder-action="remove-clause">×</button>
        </div>
      </template>`;
}

export function clauseFieldsHtml(signal: Signal): string {
  const templates: Readonly<Record<Signal, string>> = {
    time: `<input type="number" data-field="startHour" min="0" max="23" value="9" aria-label="start hour">–<input type="number" data-field="endHour" min="0" max="24" value="17" aria-label="end hour">`,
    power_source: `<select data-field="source"><option value="ac">ac</option><option value="battery">battery</option><option value="low_battery">low_battery</option></select>`,
    battery_percent: `<input type="number" data-field="below" min="1" max="99" value="30">%`,
    temperature: `&gt; <input type="number" data-field="aboveC" min="40" max="110" value="80">°C`,
    app_running: `<input type="text" data-field="executable" placeholder="steam" maxlength="64">`,
    idle: `<input type="number" data-field="seconds" min="30" max="86400" value="600">s`,
    screen: `<select data-field="state"><option value="on">on</option><option value="off">off</option><option value="locked">locked</option><option value="presentation">presentation</option></select>`,
    network: `<select data-field="state"><option value="wifi">wifi</option><option value="ethernet">ethernet</option><option value="metered">metered</option><option value="offline">offline</option></select>`,
  };
  return templates[signal];
}
