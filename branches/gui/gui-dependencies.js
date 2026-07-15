// The GUI's Dependency Manager: install/reinstall/remove the optional
// ksshaskpass helper the SensitiveActionFlow prefers. Uses a single native
// confirm dialog (not the three-gate flow) — this is the lighter tier,
// reversible, no boot/hardware risk.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const CONFIRM_KEYS = {
  install: 'dependenciesConfirmInstall',
  reinstall: 'dependenciesConfirmReinstall',
  remove: 'dependenciesConfirmRemove'
};

export class DependenciesView {
  constructor({ checkDependency, installDependency, reinstallDependency, removeDependency, notify }) {
    this.checkDependency = checkDependency;
    this.installDependency = installDependency;
    this.reinstallDependency = reinstallDependency;
    this.removeDependency = removeDependency;
    this.notify = notify;
    this.root = null;
    this.status = { installed: false, supported: false };
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('dependencies-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dependency-action]');
      if (btn) this.runAction(btn.dataset.dependencyAction);
    }, { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('dependenciesLoading'), { skeleton: true });
    try {
      this.status = await this.checkDependency('ksshaskpass');
    } catch (e) {
      logWarn('Dependency check failed:', e);
      this.status = { installed: false, supported: false };
    }
    this.render();
  }

  async runAction(action) {
    if (!window.confirm(t(CONFIRM_KEYS[action]))) return;
    const method = { install: this.installDependency, reinstall: this.reinstallDependency, remove: this.removeDependency }[action];
    const result = await method('ksshaskpass');
    this.notify(result.success ? t('dependenciesSuccess') : t('dependenciesFailure', { error: result.stderr || 'unknown error' }), result.success ? 'success' : 'error');
    await this.refresh();
  }

  render() {
    if (!this.root) return;
    const { installed, supported } = this.status;
    const statusPill = installed
      ? `<span class="pill pill-on">${escapeHtml(t('dependenciesInstalled'))}</span>`
      : `<span class="pill pill-off">${escapeHtml(t('dependenciesNotInstalled'))}</span>`;
    const actions = !supported
      ? `<p class="empty-state-hint">${escapeHtml(t('dependenciesUnsupported'))}</p>`
      : installed
        ? `<button type="button" class="action-btn" data-dependency-action="reinstall">${escapeHtml(t('dependenciesReinstall'))}</button>
           <button type="button" class="action-btn" data-dependency-action="remove">${escapeHtml(t('dependenciesRemove'))}</button>`
        : `<button type="button" class="action-btn" data-dependency-action="install">${escapeHtml(t('dependenciesInstall'))}</button>`;

    this.root.innerHTML = `
      <div class="service-item" role="listitem">
        <div class="service-item-header">
          <div class="item-info">
            <span class="item-name">ksshaskpass ${statusPill}</span>
            <span class="item-description">${escapeHtml(t('dependenciesHint'))}</span>
          </div>
          <div class="service-item-actions">${actions}</div>
        </div>
      </div>`;
    this.root.setAttribute('aria-busy', 'false');
  }
}
