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
import { escapeHtml, loadingState, themedConfirm } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, textValue } from './renderer-contracts.js';

type DependencyAction = 'install' | 'reinstall' | 'remove';
type PackageManager = 'apt' | 'dnf';
type NoticeLevel = 'error' | 'success';

interface DependencyEntry {
  readonly id: string;
  readonly label: string;
  readonly category: string;
  readonly availability: 'base' | 'repo' | 'thirdparty';
  readonly impact: string;
  readonly setupHint: string | null;
  readonly packageName: string | null;
  readonly installed: boolean;
  readonly supported: boolean;
}

interface DependenciesViewOptions {
  readonly checkAllDependencies: () => Promise<unknown>;
  readonly installDependency: (id: string) => Promise<unknown>;
  readonly reinstallDependency: (id: string) => Promise<unknown>;
  readonly removeDependency: (id: string) => Promise<unknown>;
  readonly notify: (message: string, level: NoticeLevel) => void;
}

const CONFIRM_KEYS: Readonly<Record<DependencyAction, string>> = {
  install: 'dependenciesConfirmInstall',
  reinstall: 'dependenciesConfirmReinstall',
  remove: 'dependenciesConfirmRemove'
};

// Mirrors dependency-service's manager commands so the confirm shows what will
// actually run. A preview only — main builds the real argv.


function parseEntries(value: unknown): DependencyEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const row = asRecord(candidate);
    const id = textValue(row?.id);
    const label = textValue(row?.label);
    const category = textValue(row?.category);
    const impact = textValue(row?.impact);
    const missingFields = !id || !label || !category || !impact;
    if (missingFields || row?.relevant !== true) return [];
    const availability = row.availability === 'base' || row.availability === 'thirdparty'
      ? row.availability
      : 'repo';
    return [{
      id, label, category, impact, availability,
      setupHint: textValue(row.setupHint),
      packageName: textValue(row.packageName),
      installed: row.installed === true,
      supported: row.supported === true,
    }];
  });
}

function previewCommand(action: DependencyAction, manager: PackageManager, packageName: string): string {
  const tool = manager === 'apt' ? 'apt-get' : 'dnf';
  if (manager === 'apt' && action === 'reinstall') {
    return `pkexec apt-get install --reinstall -y ${packageName}`;
  }
  return `pkexec ${tool} ${action} -y ${packageName}`;
}

export class DependenciesView {
  readonly checkAllDependencies: () => Promise<unknown>;
  readonly installDependency: (id: string) => Promise<unknown>;
  readonly reinstallDependency: (id: string) => Promise<unknown>;
  readonly removeDependency: (id: string) => Promise<unknown>;
  readonly notify: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  entries: DependencyEntry[];
  manager: PackageManager | null;
  showAll: boolean;
  listeners: AbortController | null;

  constructor({ checkAllDependencies, installDependency, reinstallDependency, removeDependency, notify }: DependenciesViewOptions) {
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

  mount(): void {
    this.root = document.getElementById('dependencies-content');
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const toggle = target.closest('[data-dependency-toggle]');
      if (toggle) {
        this.showAll = !this.showAll;
        this.render();
        return;
      }
      const btn = target.closest<HTMLElement>('[data-dependency-action]');
      if (btn) void this.runAction(btn.dataset.dependencyAction, btn.dataset.dependencyId);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('dependenciesLoading'), { skeleton: true });
    try {
      const result = await this.checkAllDependencies();
      // Hide the other distro's tools: a Fedora user is not "missing" apt-get.
      const report = asRecord(result);
      this.entries = parseEntries(report?.entries);
      this.manager = report?.manager === 'apt' || report?.manager === 'dnf' ? report.manager : null;
    } catch (e) {
      logWarn('Dependency check failed:', e);
      this.entries = [];
      this.manager = null;
    }
    this.render();
  }

  async runAction(action: unknown, id: unknown): Promise<void> {
    if (action !== 'install' && action !== 'reinstall' && action !== 'remove') return;
    if (typeof id !== 'string' || !this.manager) return;
    const entry = this.entries.find(e => e.id === id);
    if (!entry?.packageName) return;

    const command = previewCommand(action, this.manager, entry.packageName);
    const message = action === 'remove'
      ? t(CONFIRM_KEYS[action], { command, impact: entry.impact })
      : t(CONFIRM_KEYS[action], { command });
    if (!await themedConfirm(message, {
      title: action === 'remove' ? 'Remove dependency' : 'Install dependency',
      confirmLabel: action === 'remove' ? 'Remove' : 'Continue',
      danger: action === 'remove',
    })) return;

    const method: (dependencyId: string) => Promise<unknown> = {
      install: this.installDependency,
      reinstall: this.reinstallDependency,
      remove: this.removeDependency
    }[action];
    try {
      const result = asRecord(await method(id));
      this.notify(
        result?.success === true
          ? t('dependenciesSuccess')
          : t('dependenciesFailure', { error: textValue(result?.stderr) ?? 'unknown error' }),
        result?.success === true ? 'success' : 'error'
      );
    } catch (error) {
      this.notify(t('dependenciesFailure', { error: sanitizeErrorMessage(error) }), 'error');
    }
    await this.refresh();
  }

  statusPill(entry: DependencyEntry): string {
    if (entry.installed) {
      return `<span class="pill pill-on">${escapeHtml(t('dependenciesInstalled'))}</span>`;
    }
    if (entry.supported) {
      return `<span class="pill pill-off">${escapeHtml(t('dependenciesNotInstalled'))}</span>`;
    }
    return `<span class="pill pill-off">${escapeHtml(t('dependenciesAbsent'))}</span>`;
  }

  actionsFor(entry: DependencyEntry): string {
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

  render(): void {
    if (!this.root) return;

    const missing = this.entries.filter(e => !e.installed);
    const installed = this.entries.length - missing.length;
    const shown = this.showAll ? this.entries : missing;

    const summary = t('dependenciesSummary', {
      installed,
      missing: missing.length,
      manager: this.manager ?? t('dependenciesNoManager')
    });

    const groups: string[] = [];
    let lastCategory: string | null = null;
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
