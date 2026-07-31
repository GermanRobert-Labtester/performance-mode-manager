// Profiles & Automation UI — schedules, triggers, condition builder.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { isJsonObject } from '../shared/safe-json.js';

import {
  automationActionSucceeded,
  collectClause,
  isProfileKey,
  isRuleId,
  isSignal,
  parseAutomationAction,
  parseAutomationSnapshot,
  parseBuilderAction,
  parseRulePreview,
  resultError,
  stringList,
} from './gui-automation-parse.js';
import type {
  AutomationApi,
  AutomationClause,
  AutomationRule,
  AutomationSnapshot,
  AutomationViewOptions,
  Signal,
} from './gui-automation-parse.js';
import {
  clauseFieldsHtml,
  renderAutomationBuilder,
  renderAutomationSnapshot,
} from './gui-automation-render.js';
import {
  evaluateBuilder as evaluateBuilderAction,
  previewAll as previewAllAction,
  previewRule as previewRuleAction,
  removeRule as removeRuleAction,
  resetDefaults as resetDefaultsAction,
  restorePrevious as restorePreviousAction,
  saveRule as saveRuleAction,
  toggleEnabled as toggleEnabledAction,
  toggleRule as toggleRuleAction,
} from './gui-automation-actions.js';

export {
  parseAutomationRule,
  parseAutomationSnapshot,
  automationActionSucceeded,
} from './gui-automation-parse.js';

export class AutomationView {
  readonly api: AutomationApi;
  readonly notify: AutomationViewOptions['notify'];
  panel: HTMLElement | null;
  builder: HTMLElement | null;
  listeners: AbortController | null;
  snapshot: AutomationSnapshot | null;
  refreshVersion: number;

  constructor({ api, notify }: AutomationViewOptions) {
    this.api = api;
    this.notify = notify;
    this.panel = document.getElementById('automation-panel');
    this.builder = document.getElementById('automation-builder');
    this.listeners = null;
    this.snapshot = null;
    this.refreshVersion = 0;
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.refreshVersion += 1;
    this.panel = null;
    this.builder = null;
    this.snapshot = null;
  }

  bind(): void {
    if (this.listeners || !this.panel) return;
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    this.panel.addEventListener('click', event => void this.onPanelClick(event), options);
    this.builder?.addEventListener('click', event => this.onBuilderClick(event), options);
    this.builder?.addEventListener('change', event => this.onBuilderChange(event), options);
  }

  private async onPanelClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('[data-automation-action]');
    if (!button) return;
    const action = parseAutomationAction(button.dataset.automationAction);
    if (action === 'refresh') await this.refresh();
    else if (action === 'toggle-enabled') await this.toggleEnabled();
    else if (action === 'preview-all') await this.previewAll();
    else if (action === 'restore') await this.restorePrevious();
    else if (action === 'reset-defaults') await this.resetDefaults();
    else if (isRuleId(button.dataset.ruleId)) {
      if (action === 'toggle-rule') await this.toggleRule(button.dataset.ruleId);
      else if (action === 'remove-rule') await this.removeRule(button.dataset.ruleId);
      else if (action === 'preview-rule') await this.previewRule(button.dataset.ruleId);
    }
  }

  private onBuilderClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('[data-builder-action]');
    if (!button) return;
    const action = parseBuilderAction(button.dataset.builderAction);
    if (action === 'add-clause') this.addClauseRow();
    else if (action === 'remove-clause') button.closest('.automation-clause-row')?.remove();
    else if (action === 'save-rule') void this.saveRule();
    else if (action === 'evaluate') void this.evaluateBuilder();
  }

  private onBuilderChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || !target.matches('[data-clause-signal]')) return;
    const row = target.closest<HTMLElement>('.automation-clause-row');
    if (row && isSignal(target.value)) this.renderClauseFields(row, target.value);
  }

  async refresh(): Promise<void> {
    if (!this.panel) return;
    const version = ++this.refreshVersion;
    try {
      const snapshot = parseAutomationSnapshot(await this.api.automationGetSnapshot());
      if (!snapshot) throw new TypeError('Invalid automation snapshot');
      if (version !== this.refreshVersion || !this.panel) return;
      this.snapshot = snapshot;
      this.panel.innerHTML = this.renderSnapshot(snapshot);
      if (this.builder && !this.builder.dataset.initialized) {
        this.builder.innerHTML = this.renderBuilder();
        this.builder.dataset.initialized = '1';
        this.addClauseRow();
        this.addClauseRow();
      }
    } catch (error) {
      if (version === this.refreshVersion && this.panel) {
        this.panel.innerHTML = `<p class="error-text">${escapeHtml(sanitizeErrorMessage(error))}</p>`;
      }
    }
  }

  renderSnapshot(snapshot: AutomationSnapshot): string {
    return renderAutomationSnapshot(snapshot);
  }

  renderBuilder(): string {
    return renderAutomationBuilder();
  }

  addClauseRow(): void {
    const host = document.getElementById('automation-clauses');
    const template = document.getElementById('automation-clause-template');
    if (!host || !(template instanceof HTMLTemplateElement)) return;
    const source = template.content.firstElementChild;
    if (!source) return;
    const row = source.cloneNode(true);
    if (!(row instanceof HTMLElement)) return;
    host.appendChild(row);
    this.renderClauseFields(row, 'power_source');
  }

  renderClauseFields(row: HTMLElement, signal: Signal): void {
    const fields = row.querySelector<HTMLElement>('.clause-fields');
    if (!fields) return;
    fields.innerHTML = clauseFieldsHtml(signal);
  }

  collectBuilderRule(): AutomationRule | null {
    const nameInput = document.getElementById('automation-rule-name');
    const profileSelect = document.getElementById('automation-rule-profile');
    const opSelect = document.getElementById('automation-rule-op');
    const restoreInput = document.getElementById('automation-rule-restore');
    const profileKey = profileSelect instanceof HTMLSelectElement ? profileSelect.value : null;
    if (!isProfileKey(profileKey)) return null;
    const clauses: AutomationClause[] = [];
    for (const row of document.querySelectorAll('#automation-clauses .automation-clause-row')) {
      const signalSelect = row.querySelector<HTMLSelectElement>('[data-clause-signal]');
      if (!isSignal(signalSelect?.value)) return null;
      const clause = collectClause(row, signalSelect.value);
      if (!clause) return null;
      clauses.push(clause);
    }
    if (clauses.length === 0 || clauses.length > 8) return null;
    const rawName = nameInput instanceof HTMLInputElement ? nameInput.value.trim() : '';
    return {
      id: `custom-${Date.now().toString(36)}`,
      name: rawName.slice(0, 80) || 'Custom rule',
      enabled: true,
      priority: 55,
      restoreOnExit: restoreInput instanceof HTMLInputElement && restoreInput.checked,
      conditions: { op: opSelect instanceof HTMLSelectElement && opSelect.value === 'or' ? 'or' : 'and', clauses },
      action: { type: 'applyProfile', params: { profileKey } },
    };
  }

  async saveRule(): Promise<void> {
    await saveRuleAction(this);
  }

  async evaluateBuilder(): Promise<void> {
    await evaluateBuilderAction(this);
  }

  async toggleEnabled(): Promise<void> {
    await toggleEnabledAction(this);
  }

  async previewAll(): Promise<void> {
    await previewAllAction(this);
  }

  async previewRule(ruleId: string): Promise<void> {
    await previewRuleAction(this, ruleId);
  }

  async toggleRule(ruleId: string): Promise<void> {
    await toggleRuleAction(this, ruleId);
  }

  async removeRule(ruleId: string): Promise<void> {
    await removeRuleAction(this, ruleId);
  }

  async restorePrevious(): Promise<void> {
    await restorePreviousAction(this);
  }

  async resetDefaults(): Promise<void> {
    await resetDefaultsAction(this);
  }
}

