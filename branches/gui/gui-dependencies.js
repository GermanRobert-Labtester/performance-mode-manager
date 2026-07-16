// The GUI's Dependency Manager.
//
// The old version managed exactly one tool (ksshaskpass) because that was the
// whole catalogue. It now renders all of them, grouped by category, and defaults
// to showing what is MISSING — a wall of 50 green ticks buries the handful of
// things the user could actually act on.
//
// Install stays a single native confirm rather than the three-gate
// SensitiveActionFlow: this is the lighter tier — reversible, no boot or
// hardware risk — but the confirm now shows the exact command, because the set
// of things being installed is no longer one hardcoded package.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

const CONFIRM_KEYS = {
  install: 'dependenciesConfirmInstall',
  reinstall: 'dependenciesConfirmReinstall',
  remove: 'dependenciesConfirmRemove'
};

// Mirrors dependency-service's manager commands so the confirm shows what will
// actually run. A preview only — main builds the real argv.
function previewCommand(action, manager, packageName) {
  const tool = manager === 'apt' ? 'apt-get' : 'dnf';
  if (manager === 'apt' && action === 'reinstall') {
    return `pkexec apt-get install --reinstall -y ${packageName}`;
  }
  return `pkexec ${tool} ${action} -y ${packageName}`;
}

export class DependenciesView {
  constructor({ checkAllDependencies, installDependency, reinstallDependency, removeDependency, notify }) {
    this.checkAllDependencies = checkAllDependencies;
    this.installDependency = installDependency;
    this.reinstallDependency = reinstallDependency;
    this.removeDependency = removeDependency;
    this.notify = notify;
    this.root = null;
    this.entries = [];
    this.manager = null;
    this.showAll = false;
    this.listeners = null;
  }

  mount() {
    this.root = document.getElementById('dependencies-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-dependency-toggle]');
      if (toggle) {
        this.showAll = !this.showAll;
        this.render();
        return;
      }
      const btn = e.target.closest('[data-dependency-action]');
      if (btn) this.runAction(btn.dataset.dependencyAction, btn.dataset.dependencyId);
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
      const result = await this.checkAllDependencies();
      // Hide the other distro's tools: a Fedora user is not "missing" apt-get.
      this.entries = (result?.entries ?? []).filter(entry => entry.relevant);
      this.manager = result?.manager ?? null;
    } catch (e) {
      logWarn('Dependency check failed:', e);
      this.entries = [];
      this.manager = null;
    }
    this.render();
  }

  async runAction(action, id) {
    const entry = this.entries.find(e => e.id === id);
    if (!entry) return;

    const command = previewCommand(action, this.manager, entry.packageName);
    const message = action === 'remove'
      ? t(CONFIRM_KEYS[action], { command, impact: entry.impact })
      : t(CONFIRM_KEYS[action], { command });
    if (!window.confirm(message)) return;

    const method = {
      install: this.installDependency,
      reinstall: this.reinstallDependency,
      remove: this.removeDependency
    }[action];
    const result = await method(id);
    this.notify(
      result.success
        ? t('dependenciesSuccess')
        : t('dependenciesFailure', { error: result.stderr || 'unknown error' }),
      result.success ? 'success' : 'error'
    );
    await this.refresh();
  }

  statusPill(entry) {
    if (entry.installed) {
      return `<span class="pill pill-on">${escapeHtml(t('dependenciesInstalled'))}</span>`;
    }
    if (entry.supported) {
      return `<span class="pill pill-off">${escapeHtml(t('dependenciesNotInstalled'))}</span>`;
    }
    return `<span class="pill pill-off">${escapeHtml(t('dependenciesAbsent'))}</span>`;
  }

  actionsFor(entry) {
    // A third-party tool gets its setup hint instead of a button: an install we
    // know will fail is worse than no button at all.
    if (entry.availability === 'thirdparty') {
      return `<p class="empty-state-hint">${escapeHtml(entry.setupHint ?? t('dependenciesThirdParty'))}</p>`;
    }
    if (entry.availability === 'base' || !entry.supported) return '';
    if (entry.installed) {
      return `<button type="button" class="action-btn" data-dependency-action="reinstall" data-dependency-id="${escapeHtml(entry.id)}">${escapeHtml(t('dependenciesReinstall'))}</button>
              <button type="button" class="action-btn" data-dependency-action="remove" data-dependency-id="${escapeHtml(entry.id)}">${escapeHtml(t('dependenciesRemove'))}</button>`;
    }
    return `<button type="button" class="action-btn" data-dependency-action="install" data-dependency-id="${escapeHtml(entry.id)}">${escapeHtml(t('dependenciesInstall'))}</button>`;
  }

  render() {
    if (!this.root) return;

    const missing = this.entries.filter(e => !e.installed);
    const installed = this.entries.length - missing.length;
    const shown = this.showAll ? this.entries : missing;

    const summary = t('dependenciesSummary', {
      installed,
      missing: missing.length,
      manager: this.manager ?? t('dependenciesNoManager')
    });

    const groups = [];
    let lastCategory = null;
    for (const entry of shown) {
      if (entry.category !== lastCategory) {
        groups.push(`<h4 class="theme-group-label">${escapeHtml(entry.category)}</h4>`);
        lastCategory = entry.category;
      }
      groups.push(`
        <div class="service-item" role="listitem">
          <div class="service-item-header">
            <div class="item-info">
              <span class="item-name">${escapeHtml(entry.label)} ${this.statusPill(entry)}</span>
              <span class="item-description">${escapeHtml(entry.impact)}</span>
            </div>
            <div class="service-item-actions">${this.actionsFor(entry)}</div>
          </div>
        </div>`);
    }

    const body = shown.length === 0
      ? `<p class="empty-state-hint">${escapeHtml(t('dependenciesAllPresent'))}</p>`
      : groups.join('');

    const unsupportedNote = this.manager
      ? ''
      : `<p class="empty-state-hint">${escapeHtml(t('dependenciesUnsupported'))}</p>`;

    this.root.innerHTML = `
      <p class="item-description">${escapeHtml(summary)}</p>
      ${unsupportedNote}
      <button type="button" class="action-btn" data-dependency-toggle="1">
        ${escapeHtml(this.showAll ? t('dependenciesShowMissing') : t('dependenciesShowAll'))}
      </button>
      ${body}`;
    this.root.setAttribute('aria-busy', 'false');
  }
}
