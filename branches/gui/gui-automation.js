// Profiles & Automation UI — schedules, triggers, condition builder.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';

const PROFILE_OPTIONS = [
  'balanced', 'power-saver', 'performance', 'extreme-power', 'extreme-performance',
];

const SIGNAL_OPTIONS = [
  'time', 'power_source', 'battery_percent', 'temperature',
  'app_running', 'idle', 'screen', 'network',
];

export class AutomationView {
  constructor({ api, notify }) {
    this.api = api;
    this.notify = notify;
    this.panel = document.getElementById('automation-panel');
    this.builder = document.getElementById('automation-builder');
    this._bound = false;
    this.snapshot = null;
  }

  destroy() {
    this._bound = false;
    this.panel = null;
    this.builder = null;
    this.snapshot = null;
  }

  bind() {
    if (this._bound || !this.panel) return;
    this._bound = true;
    this.panel.addEventListener('click', e => this.onPanelClick(e));
    this.builder?.addEventListener('click', e => this.onBuilderClick(e));
    this.builder?.addEventListener('change', e => this.onBuilderChange(e));
  }

  async onPanelClick(e) {
    const btn = e.target.closest('[data-automation-action]');
    if (!btn) return;
    const action = btn.dataset.automationAction;
    if (action === 'refresh') await this.refresh();
    if (action === 'toggle-enabled') await this.toggleEnabled();
    if (action === 'preview-all') await this.previewAll();
    if (action === 'restore') await this.restorePrevious();
    if (action === 'reset-defaults') await this.resetDefaults();
    if (action === 'toggle-rule') await this.toggleRule(btn.dataset.ruleId);
    if (action === 'remove-rule') await this.removeRule(btn.dataset.ruleId);
    if (action === 'preview-rule') await this.previewRule(btn.dataset.ruleId);
  }

  onBuilderClick(e) {
    const btn = e.target.closest('[data-builder-action]');
    if (!btn) return;
    if (btn.dataset.builderAction === 'add-clause') this.addClauseRow();
    if (btn.dataset.builderAction === 'remove-clause') {
      btn.closest('.automation-clause-row')?.remove();
    }
    if (btn.dataset.builderAction === 'save-rule') this.saveRule();
    if (btn.dataset.builderAction === 'evaluate') this.evaluateBuilder();
  }

  onBuilderChange(e) {
    if (e.target.matches('[data-clause-signal]')) {
      const row = e.target.closest('.automation-clause-row');
      if (row) this.renderClauseFields(row, e.target.value);
    }
  }

  async refresh() {
    if (!this.panel) return;
    try {
      this.snapshot = await this.api.automationGetSnapshot();
      this.panel.innerHTML = this.renderSnapshot(this.snapshot);
      if (this.builder && !this.builder.dataset.initialized) {
        this.builder.innerHTML = this.renderBuilder();
        this.builder.dataset.initialized = '1';
        this.addClauseRow();
        this.addClauseRow();
      }
    } catch (error) {
      this.panel.innerHTML = `<p class="error-text">${escapeHtml(sanitizeErrorMessage(error))}</p>`;
    }
  }

  renderSnapshot(snap) {
    const ctx = snap?.context ?? {};
    const evalPrimary = snap?.evaluation?.primary;
    const rules = snap?.rules ?? [];
    const ruleRows = rules.map(rule => `
      <li class="automation-rule-item">
        <div class="automation-rule-head">
          <strong>${escapeHtml(rule.name ?? rule.id)}</strong>
          <span class="status-badge">${rule.enabled === false ? escapeHtml(t('automationDisabled')) : escapeHtml(t('automationEnabled'))}</span>
        </div>
        <p class="hint">${escapeHtml(t('automationPriority'))}: ${rule.priority ?? 50} · ${escapeHtml(rule.action?.params?.profileKey ?? '')}</p>
        <p class="hint"><code>${escapeHtml((rule.conditions?.clauses ?? []).map(c => c.signal).join(` ${rule.conditions?.op ?? 'and'} `))}</code></p>
        <div class="automation-rule-actions">
          <button type="button" class="action-btn" data-automation-action="preview-rule" data-rule-id="${escapeHtml(rule.id)}">${escapeHtml(t('automationPreview'))}</button>
          <button type="button" class="action-btn" data-automation-action="toggle-rule" data-rule-id="${escapeHtml(rule.id)}">${escapeHtml(t('automationToggle'))}</button>
          <button type="button" class="action-btn" data-automation-action="remove-rule" data-rule-id="${escapeHtml(rule.id)}">${escapeHtml(t('automationRemove'))}</button>
        </div>
      </li>`).join('') || `<li>${escapeHtml(t('automationNoRules'))}</li>`;

    return `
      <div class="automation-grid">
        <section class="automation-card">
          <h3>${escapeHtml(t('automationStatusTitle'))}</h3>
          <p>${escapeHtml(t('automationEngine'))}: <strong>${snap?.enabled ? t('automationOn') : t('automationOff')}</strong></p>
          <p>${escapeHtml(t('automationActiveRule'))}: <code>${escapeHtml(snap?.activeRuleId ?? '—')}</code></p>
          <p>${escapeHtml(t('automationCurrentProfile'))}: <code>${escapeHtml(snap?.currentProfile ?? '—')}</code></p>
          ${evalPrimary ? `<p class="hint">${escapeHtml(t('automationWouldApply'))}: <strong>${escapeHtml(evalPrimary.action?.params?.profileKey ?? '')}</strong> (${escapeHtml(evalPrimary.reason ?? '')})</p>` : ''}
          <button type="button" class="action-btn" data-automation-action="toggle-enabled">${escapeHtml(snap?.enabled ? t('automationDisable') : t('automationEnable'))}</button>
          <button type="button" class="action-btn" data-automation-action="restore">${escapeHtml(t('automationRestore'))}</button>
          <button type="button" class="action-btn" data-automation-action="preview-all">${escapeHtml(t('automationSimulateAll'))}</button>
          <button type="button" class="action-btn" data-automation-action="reset-defaults">${escapeHtml(t('automationResetDefaults'))}</button>
        </section>
        <section class="automation-card">
          <h3>${escapeHtml(t('automationContextTitle'))}</h3>
          <ul class="automation-kv">
            <li>${escapeHtml(t('automationCtxPower'))}: ${ctx.onBattery ? t('automationOnBattery') : t('automationOnAc')} ${ctx.batteryPercent != null ? `(${ctx.batteryPercent}%)` : ''}</li>
            <li>${escapeHtml(t('automationCtxTemp'))}: ${ctx.cpuTempC != null ? `${ctx.cpuTempC}°C` : '—'}</li>
            <li>${escapeHtml(t('automationCtxIdle'))}: ${ctx.idleSeconds != null ? `${ctx.idleSeconds}s` : '—'}</li>
            <li>${escapeHtml(t('automationCtxScreen'))}: ${escapeHtml(ctx.screenState ?? '—')}</li>
            <li>${escapeHtml(t('automationCtxNetwork'))}: ${escapeHtml(ctx.networkState ?? '—')}</li>
            <li>${escapeHtml(t('automationCtxApps'))}: ${escapeHtml((ctx.runningApps ?? []).slice(0, 6).join(', ') || '—')}</li>
          </ul>
        </section>
        <section class="automation-card automation-card-wide">
          <h3>${escapeHtml(t('automationRulesTitle'))}</h3>
          <ul class="automation-list">${ruleRows}</ul>
          <button type="button" class="action-btn" data-automation-action="refresh">${escapeHtml(t('automationRefresh'))}</button>
        </section>
      </div>`;
  }

  renderBuilder() {
    const profileOpts = PROFILE_OPTIONS.map(p => `<option value="${p}">${p}</option>`).join('');
    const signalOpts = SIGNAL_OPTIONS.map(s => `<option value="${s}">${s}</option>`).join('');
    return `
      <h3>${escapeHtml(t('automationBuilderTitle'))}</h3>
      <p class="hint">${escapeHtml(t('automationBuilderHint'))}</p>
      <div class="automation-builder-form">
        <label>${escapeHtml(t('automationRuleName'))}
          <input type="text" id="automation-rule-name" maxlength="80" placeholder="Work hours + cool CPU">
        </label>
        <label>${escapeHtml(t('automationProfile'))}
          <select id="automation-rule-profile">${profileOpts}</select>
        </label>
        <label>${escapeHtml(t('automationLogic'))}
          <select id="automation-rule-op">
            <option value="and">AND</option>
            <option value="or">OR</option>
          </select>
        </label>
        <label class="automation-check">
          <input type="checkbox" id="automation-rule-restore"> ${escapeHtml(t('automationRestoreOnExit'))}
        </label>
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
          <select data-clause-signal class="clause-signal">${signalOpts}</select>
          <span class="clause-fields"></span>
          <button type="button" class="action-btn" data-builder-action="remove-clause">×</button>
        </div>
      </template>`;
  }

  addClauseRow() {
    const host = document.getElementById('automation-clauses');
    const tpl = document.getElementById('automation-clause-template');
    if (!host || !tpl) return;
    const row = tpl.content.firstElementChild.cloneNode(true);
    host.appendChild(row);
    this.renderClauseFields(row, 'power_source');
  }

  renderClauseFields(row, signal) {
    const fields = row.querySelector('.clause-fields');
    if (!fields) return;
    const templates = {
      time: `<input type="number" data-field="startHour" min="0" max="23" value="9" aria-label="start hour">–<input type="number" data-field="endHour" min="0" max="24" value="17" aria-label="end hour">`,
      power_source: `<select data-field="source"><option value="ac">ac</option><option value="battery">battery</option><option value="low_battery">low_battery</option></select>`,
      battery_percent: `<input type="number" data-field="below" min="1" max="99" value="30">%`,
      temperature: `&gt; <input type="number" data-field="aboveC" min="40" max="110" value="80">°C`,
      app_running: `<input type="text" data-field="executable" placeholder="steam" maxlength="64">`,
      idle: `<input type="number" data-field="seconds" min="30" value="600">s`,
      screen: `<select data-field="state"><option value="on">on</option><option value="off">off</option><option value="locked">locked</option><option value="presentation">presentation</option></select>`,
      network: `<select data-field="state"><option value="wifi">wifi</option><option value="ethernet">ethernet</option><option value="metered">metered</option><option value="offline">offline</option></select>`,
    };
    fields.innerHTML = templates[signal] ?? '';
  }

  collectBuilderRule() {
    const name = document.getElementById('automation-rule-name')?.value?.trim() || 'Custom rule';
    const profileKey = document.getElementById('automation-rule-profile')?.value;
    const op = document.getElementById('automation-rule-op')?.value ?? 'and';
    const restoreOnExit = document.getElementById('automation-rule-restore')?.checked === true;
    const clauses = [];
    for (const row of document.querySelectorAll('#automation-clauses .automation-clause-row')) {
      const signal = row.querySelector('[data-clause-signal]')?.value;
      if (!signal) continue;
      const clause = { signal };
      for (const input of row.querySelectorAll('[data-field]')) {
        const key = input.dataset.field;
        const raw = input.type === 'number' ? Number(input.value) : input.value;
        if (raw === '' || raw == null) continue;
        clause[key] = raw;
      }
      clauses.push(clause);
    }
    return {
      id: `custom-${Date.now().toString(36)}`,
      name,
      enabled: true,
      priority: 55,
      restoreOnExit,
      conditions: { op, clauses },
      action: { type: 'applyProfile', params: { profileKey } },
    };
  }

  async saveRule() {
    try {
      const rule = this.collectBuilderRule();
      const result = await this.api.automationSaveRule(rule);
      if (!result?.success) {
        this.notify(result?.error ?? t('automationSaveFailed'), 'error');
        return;
      }
      this.notify(t('automationSaveOk'), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async evaluateBuilder() {
    const out = document.getElementById('automation-builder-result');
    try {
      const rule = this.collectBuilderRule();
      const evalResult = await this.api.automationEvaluateConditions(rule.conditions);
      const matched = evalResult?.result?.matched;
      out.textContent = matched
        ? t('automationEvaluateMatch', { reasons: (evalResult?.result?.reasons ?? []).join(', ') })
        : t('automationEvaluateNoMatch');
    } catch (error) {
      out.textContent = sanitizeErrorMessage(error);
    }
  }

  async toggleEnabled() {
    try {
      const enabled = !(this.snapshot?.enabled);
      await this.api.automationSetEnabled({ enabled });
      this.notify(enabled ? t('automationEnabledMsg') : t('automationDisabledMsg'), 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async previewAll() {
    try {
      const preview = await this.api.automationPreviewAll();
      const firing = (preview?.rules ?? []).filter(r => r.wouldFire).length;
      this.notify(t('automationPreviewSummary', { firing, total: preview?.rules?.length ?? 0 }), 'info');
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async previewRule(ruleId) {
    try {
      const preview = await this.api.automationPreviewRule({ ruleId });
      this.notify(
        preview?.wouldFire
          ? t('automationRuleWouldFire', { profile: preview?.action?.params?.profileKey ?? '', reason: preview?.reason ?? '' })
          : t('automationRuleIdle', { reason: preview?.reason ?? '' }),
        'info',
      );
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async toggleRule(ruleId) {
    const rule = this.snapshot?.rules?.find(r => r.id === ruleId);
    if (!rule) return;
    try {
      await this.api.automationSaveRule({ ...rule, enabled: rule.enabled === false });
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async removeRule(ruleId) {
    try {
      await this.api.automationRemoveRule(ruleId);
      this.notify(t('automationRemoved'), 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async restorePrevious() {
    try {
      const result = await this.api.automationRestorePrevious();
      this.notify(
        result?.success !== false ? t('automationRestored') : (result?.error ?? t('automationRestoreFailed')),
        result?.success !== false ? 'success' : 'error',
      );
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async resetDefaults() {
    try {
      await this.api.automationResetDefaults();
      this.notify(t('automationDefaultsRestored'), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }
}