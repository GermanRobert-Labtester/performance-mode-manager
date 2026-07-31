// Keyboard help overlay for the command palette surface.
import type { KeySpec } from '../shared/ui/keybindings.js';
import { formatKeySpec } from '../shared/ui/keybindings.js';
import { actionsForScope, type ActionScope } from '../shared/ui/action-registry.js';
import { clipboardPayload } from '../shared/ui/clipboard.js';
import { warn as logWarn } from './log.js';
import type { HelpOverlayOptions } from './gui-command-palette-parse.js';

export class HelpOverlay {
  readonly bindings: ReadonlyMap<string, KeySpec>;
  root: HTMLElement | null;
  open: boolean;
  lastFocus: HTMLElement | null;
  listeners: AbortController | null;

  constructor({ bindings }: HelpOverlayOptions) {
    this.bindings = bindings;
    this.root = null;
    this.open = false;
    this.lastFocus = null;
    this.listeners = null;
  }

  mount(): void {
    if (this.root) return;
    const root = document.createElement('div');
    root.className = 'help-overlay';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Keyboard help');
    root.innerHTML = `
      <div class="help-overlay-backdrop" data-help-close></div>
      <div class="help-overlay-panel" tabindex="-1">
        <h2 class="help-overlay-title">Keyboard shortcuts</h2>
        <div class="help-overlay-body"></div>
        <button type="button" class="help-overlay-close" data-help-close>Close (Esc)</button>
      </div>`;
    document.body.appendChild(root);
    this.root = root;
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    root.querySelectorAll('[data-help-close]').forEach((element) => {
      element.addEventListener('click', () => this.close(), options);
    });
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>('.help-overlay-close')?.focus();
      }
    }, options);
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root?.remove();
    this.root = null;
    this.lastFocus = null;
    this.open = false;
  }

  toggle(scope: ActionScope = 'menu'): void {
    if (this.open) this.close();
    else this.show(scope);
  }

  show(scope: ActionScope = 'menu'): void {
    this.mount();
    if (!this.root) return;
    const body = this.root.querySelector<HTMLElement>('.help-overlay-body');
    const panel = this.root.querySelector<HTMLElement>('.help-overlay-panel');
    if (!body || !panel) return;
    body.textContent = '';
    const actions = actionsForScope(scope, 'gui').filter((action) => action.defaultKey);
    for (const category of [...new Set(actions.map((action) => action.category))]) {
      const heading = document.createElement('h3');
      heading.className = 'help-overlay-category';
      heading.textContent = category;
      body.appendChild(heading);
      const table = document.createElement('dl');
      table.className = 'help-overlay-list';
      for (const action of actions.filter((candidate) => candidate.category === category)) {
        const key = document.createElement('dt');
        const keyboard = document.createElement('kbd');
        keyboard.textContent = formatKeySpec(this.bindings.get(action.id)) || action.defaultKey || '';
        key.appendChild(keyboard);
        const label = document.createElement('dd');
        label.textContent = `${action.title} — ${action.description}`;
        table.append(key, label);
      }
      body.appendChild(table);
    }
    this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.open = true;
    this.root.hidden = false;
    panel.focus();
  }

  close(): void {
    if (!this.root) return;
    this.open = false;
    this.root.hidden = true;
    if (this.lastFocus?.isConnected) this.lastFocus.focus();
    this.lastFocus = null;
  }
}

export async function copyToClipboard(item: unknown): Promise<boolean> {
  const text = typeof item === 'string' ? item : clipboardPayload(item);
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    logWarn('Clipboard write failed:', error);
    return false;
  }
}
