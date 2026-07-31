// GUI command palette (Ctrl+K) and help overlay (?).
// Both are views of the shared action registry, so the frontends cannot drift.

import { fuzzyFilter, type FuzzyHit } from '../shared/ui/fuzzy.js';
import { formatKeySpec, type KeySpec } from '../shared/ui/keybindings.js';
import { clipboardPayload } from '../shared/ui/clipboard.js';
import { SEARCH_CATEGORIES, type SearchCategory } from '../shared/ui/search-index.js';
import { warn as logWarn } from './log.js';

import {
  actionById,
  actionsForSurface,
  type ActionDefinition,
} from '../shared/ui/action-registry.js';
import {
  GUI_ACTION_IDS,
  MAX_RESULTS,
  highlight,
  parseGlobalSearchResponse,
  positions,
  searchText,
} from './gui-command-palette-parse.js';
import { renderPaletteList } from './gui-command-palette-render.js';
import type {
  CommandPaletteOptions,
  HelpOverlayOptions,
  LiveSearchGroup,
  PaletteResult,
} from './gui-command-palette-parse.js';

export {
  parseGlobalSearchResponse,
} from './gui-command-palette-parse.js';
export { HelpOverlay, copyToClipboard } from './gui-command-palette-help.js';

export class CommandPalette {
  readonly bindings: ReadonlyMap<string, KeySpec>;
  readonly onRun: CommandPaletteOptions['onRun'];
  readonly search: NonNullable<CommandPaletteOptions['search']> | null;
  readonly actions: readonly Readonly<ActionDefinition>[];
  actionResults: PaletteResult[];
  searchGroups: LiveSearchGroup[];
  results: PaletteResult[];
  generation: number;
  index: number;
  open: boolean;
  root: HTMLElement | null;
  input: HTMLInputElement | null;
  list: HTMLUListElement | null;
  lastFocus: HTMLElement | null;
  listeners: AbortController | null;

  constructor({ bindings, onRun, search = null }: CommandPaletteOptions) {
    this.bindings = bindings;
    this.onRun = onRun;
    // Search is injected because its providers read /proc and invoke tools in main.
    this.search = search;
    this.actions = actionsForSurface('gui');
    this.actionResults = [];
    this.searchGroups = [];
    this.results = [];
    this.generation = 0;
    this.index = 0;
    this.open = false;
    this.root = null;
    this.input = null;
    this.list = null;
    this.lastFocus = null;
    this.listeners = null;
  }

  mount(): void {
    if (this.root) return;
    const root = document.createElement('div');
    root.className = 'command-palette';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Command palette');
    root.innerHTML = `
      <div class="command-palette-backdrop" data-palette-close></div>
      <div class="command-palette-panel">
        <input class="command-palette-input" type="text" autocomplete="off" spellcheck="false"
               placeholder="Search actions…" aria-label="Search actions"
               aria-controls="command-palette-list" aria-autocomplete="list">
        <ul class="command-palette-list" id="command-palette-list" role="listbox"></ul>
        <div class="command-palette-footer"><span>↑↓ Navigate</span><span>↵ Run</span><span>Esc Close</span></div>
      </div>`;
    const input = root.querySelector<HTMLInputElement>('.command-palette-input');
    const list = root.querySelector<HTMLUListElement>('.command-palette-list');
    const backdrop = root.querySelector<HTMLElement>('[data-palette-close]');
    if (!input || !list || !backdrop) return;
    document.body.appendChild(root);
    this.root = root;
    this.input = input;
    this.list = list;
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    input.addEventListener('input', () => this.filter(input.value), options);
    input.addEventListener('keydown', event => this.onKeydown(event), options);
    backdrop.addEventListener('click', () => this.close(), options);
    list.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const item = target.closest<HTMLElement>('[data-action-id]');
      if (item?.dataset.actionId) this.run(item.dataset.actionId);
    }, options);
  }

  destroy(): void {
    this.generation += 1;
    this.listeners?.abort();
    this.listeners = null;
    this.root?.remove();
    this.root = null;
    this.input = null;
    this.list = null;
    this.lastFocus = null;
    this.actionResults = [];
    this.searchGroups = [];
    this.results = [];
    this.open = false;
  }

  toggle(): void {
    if (this.open) this.close();
    else this.show();
  }

  show(): void {
    this.mount();
    if (!this.root || !this.input || !this.list) return;
    this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.open = true;
    this.root.hidden = false;
    this.input.value = '';
    this.filter('');
    this.input.focus();
  }

  close(): void {
    if (!this.root) return;
    this.generation += 1;
    this.open = false;
    this.root.hidden = true;
    if (this.lastFocus?.isConnected) this.lastFocus.focus();
    this.lastFocus = null;
  }

  filter(query: unknown): void {
    const normalized = typeof query === 'string' ? query : '';
    this.actionResults = fuzzyFilter(normalized, this.actions, searchText)
      .slice(0, MAX_RESULTS)
      .map(result => ({ ...result, group: null }));
    // Never display live rows belonging to the previous query while the new
    // providers are still answering.
    this.searchGroups = [];
    this.results = this.merge();
    this.index = 0;
    this.render();
    this.requestSearch(normalized);
  }

  merge(): PaletteResult[] {
    const merged = [...this.actionResults];
    for (const group of this.searchGroups) {
      for (const result of group.results) merged.push({ ...result, group: group.category });
    }
    return merged;
  }

  requestSearch(query: string): void {
    // Every request, including an empty query, invalidates the preceding one.
    const mine = ++this.generation;
    if (!this.search || !query.trim()) return;
    Promise.resolve()
      .then(() => this.search?.(query))
      .then((payload) => {
        if (mine !== this.generation || !this.open) return;
        this.searchGroups = parseGlobalSearchResponse(payload);
        this.results = this.merge();
        this.index = Math.min(this.index, Math.max(0, this.results.length - 1));
        this.render();
      })
      .catch((error: unknown) => {
        logWarn('Global search failed:', error);
      });
  }

  render(): void {
    renderPaletteList(this);
  }

  move(step: number): void {
    if (this.results.length === 0 || !Number.isFinite(step)) return;
    this.index = Math.max(0, Math.min(this.results.length - 1, this.index + Math.trunc(step)));
    this.render();
    this.list?.querySelector('.command-palette-item.selected')?.scrollIntoView({ block: 'nearest' });
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.move(-1);
    } else if (event.key === 'Tab') {
      // The palette has one interactive control; keep modal focus on it.
      event.preventDefault();
      this.input?.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const action = this.results[this.index]?.item;
      const actionId = action && ('actionId' in action ? action.actionId : action.id);
      if (actionId) this.run(actionId);
    }
  }

  run(actionId: unknown): void {
    if (typeof actionId !== 'string' || !GUI_ACTION_IDS.has(actionId) || !actionById(actionId)) return;
    this.close();
    try {
      this.onRun(actionId);
    } catch (error) {
      logWarn(`Command palette action "${actionId}" failed:`, error);
    }
  }
}
