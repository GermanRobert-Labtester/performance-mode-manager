// GUI: Codex deep diagnostics — immediate system forensics.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { cloneJsonRecord, isJsonObject } from '../shared/safe-json.js';

import {
  badge,
  count,
  errorMessage,
  mutationResult,
  parseCodexCommand,
  parseCodexSnapshot,
  parsePluginCatalog,
  safeInteger,
  safePercent,
  severity,
} from './gui-codex-parse.js';
import type {
  CodexSnapshot,
  CodexViewOptions,
} from './gui-codex-parse.js';

export {
  parseCodexSnapshot,
  parseCodexCommand,
  ValueReader,
} from './gui-codex-parse.js';

import { renderCodexHtml } from './gui-codex-render.js';

export class CodexView {
  private root: HTMLElement | null = null;
  private data: CodexSnapshot | null = null;
  private listeners: AbortController | null = null;
  private busy = false;
  private refreshGeneration = 0;

  constructor(private readonly options: CodexViewOptions) {}

  mount(): void {
    this.root = document.getElementById('codex-content');
    if (!this.root) return;
    this.listeners?.abort();
    this.listeners = new AbortController();
    this.root.addEventListener('click', (event) => {
      void this.onClick(event);
    }, { signal: this.listeners.signal });
  }

  destroy(): void {
    this.refreshGeneration += 1;
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  private async requireFreshAuth(): Promise<boolean> {
    const result = await this.options.authenticateFresh();
    return isJsonObject(result) && result.ok === true;
  }

  private notifyMutation(value: unknown, successMessage: string): boolean {
    const result = mutationResult(value);
    this.options.notify(result.success ? successMessage : (result.error || t('codexPluginInstallFailed')), result.success ? 'success' : 'error');
    return result.success;
  }

  async onClick(event: Event): Promise<void> {
    if (!(event.target instanceof Element) || this.busy) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-codex-action]');
    if (!button) return;
    const command = parseCodexCommand(button.dataset.codexAction, button.dataset, this.data);
    if (!command) {
      this.options.notify(t('codexPluginInstallFailed'), 'error');
      return;
    }
    this.busy = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await this.dispatchCommand(command);
    } catch (error) {
      logWarn('Codex action failed:', error);
      this.options.notify(errorMessage(error), 'error');
    } finally {
      this.busy = false;
      button.removeAttribute('aria-busy');
    }
  }

  private async dispatchCommand(command: NonNullable<ReturnType<typeof parseCodexCommand>>): Promise<void> {
    if ('freshAuth' in command && command.freshAuth && !await this.requireFreshAuth()) {
      this.options.notify(t('sysAuthFailed'), 'warning');
      return;
    }
    const handlers: Record<string, () => Promise<void>> = {
      refresh: () => this.refresh(),
      baseline: () => this.runBaseline(),
      updates: () => this.runUpdatesCheck(),
      bpftrace: async () => {
        if (command.action !== 'bpftrace') return;
        this.options.notify(t('codexBpftraceRunning', { id: command.id }), 'info');
        this.notifyMutation(await this.options.runBpftraceScript(command.id, 15), t('codexBpftraceDone'));
      },
      'install-plugin': async () => {
        if (command.action !== 'install-plugin') return;
        if (this.notifyMutation(await this.options.installPlugin(command.payload), t('codexPluginInstalled', { id: command.payload.id }))) {
          await this.refresh();
        }
      },
      'remove-plugin': async () => {
        if (command.action !== 'remove-plugin') return;
        if (this.notifyMutation(await this.options.removePlugin(command.id), t('codexPluginRemoved', { id: command.id }))) {
          await this.refresh();
        }
      },
      'export-ansible': async () => {
        await navigator.clipboard.writeText(this.data?.ansibleExport ?? '');
        this.options.notify(t('codexAnsibleCopied'), 'success');
      },
      'export-shell': async () => {
        await navigator.clipboard.writeText(this.data?.shellExport ?? '');
        this.options.notify(t('codexShellCopied'), 'success');
      },
      'export-community': () => this.exportCommunity(),
      'refresh-catalog': () => this.refreshCatalog(),
    };
    const handler = handlers[command.action];
    if (handler) await handler();
  }

  private async runBaseline(): Promise<void> {
    const result = await this.options.saveSysctlBaseline();
    const saved = isJsonObject(result) && typeof result.saved === 'number' && Number.isSafeInteger(result.saved) && result.saved >= 0
      ? result.saved
      : null;
    if (saved === null) {
      this.options.notify(isJsonObject(result) && typeof result.error === 'string' ? result.error : t('codexPluginInstallFailed'), 'error');
      return;
    }
    this.options.notify(t('codexBaselineSaved', { count: saved }), 'success');
    await this.refresh();
  }

  private async runUpdatesCheck(): Promise<void> {
    const result = await this.options.checkCodexUpdates();
    if (!isJsonObject(result) || result.available === false || typeof result.updateAvailable !== 'boolean') {
      this.options.notify(isJsonObject(result) && typeof result.error === 'string' ? result.error : t('codexPluginInstallFailed'), 'error');
      return;
    }
    const version = typeof result.version === 'string' ? result.version.slice(0, 120) : '—';
    this.options.notify(
      result.updateAvailable ? t('codexUpdateAvailable', { version }) : t('codexUpToDate'),
      result.updateAvailable ? 'info' : 'success',
    );
  }

  private async exportCommunity(): Promise<void> {
    const raw = await this.options.exportCommunityImpact(true);
    const result = cloneJsonRecord(raw, { maxDepth: 10, maxNodes: 10_000, maxStringLength: 16_384 });
    if (!result || result.allowed !== true) {
      this.options.notify(t('codexCommunityDenied'), 'warning');
      return;
    }
    await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    this.options.notify(t('codexCommunityCopied'), 'success');
  }

  private async refreshCatalog(): Promise<void> {
    const catalog = parsePluginCatalog(await this.options.getPluginCatalog(''));
    if (!catalog || !this.data) {
      this.options.notify(t('codexPluginInstallFailed'), 'error');
      return;
    }
    this.data.plugins = {
      ...catalog,
      loadedCount: this.data.plugins.loadedCount,
      installedIds: this.data.plugins.installedIds,
      installedCount: this.data.plugins.installedCount,
    };
    this.render();
    this.options.notify(catalog.catalogOffline ? t('codexCatalogOffline') : t('codexCatalogRefreshed'), catalog.catalogOffline ? 'warning' : 'success');
  }

  async refresh(): Promise<void> {
    const root = this.root;
    if (!root) return;
    const generation = ++this.refreshGeneration;
    // The shell ships this panel aria-busy="true"; clearing it is what tells a
    // screen reader the live region may be announced again.
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = loadingState(t('codexLoading'));
    try {
      const snapshot = parseCodexSnapshot(await this.options.getCodexSnapshot());
      if (!snapshot) throw new Error('Invalid Codex diagnostics snapshot');
      if (generation !== this.refreshGeneration || this.root !== root) return;
      this.data = snapshot;
      this.render();
    } catch (error) {
      if (generation !== this.refreshGeneration || this.root !== root) return;
      root.innerHTML = loadingState(errorMessage(error), { error: true });
    } finally {
      // A superseded refresh must not clear the flag a newer one just set.
      if (generation === this.refreshGeneration) root.setAttribute('aria-busy', 'false');
    }
  }







  render(): void {
    const root = this.root;
    if (!root || !this.data) return;
    root.innerHTML = renderCodexHtml(this.data);
  }
}
