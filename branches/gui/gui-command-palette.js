// GUI command palette (Ctrl+K) and help overlay (?).
//
// Both are views of the shared action registry — the same one the TUI uses — so
// the two frontends cannot drift apart on what exists or what it is called.
//
// Every colour comes from the existing theme tokens in gui-themes.css. Nothing
// here introduces a hex value, which is what lets all 32 themes style the
// palette for free, and it honours the existing data-effects axis so
// reduced-motion users get no transition.

import { fuzzyFilter } from '../shared/ui/fuzzy.js';
import { actionsForScope, actionsForSurface } from '../shared/ui/action-registry.js';
import { formatKeySpec } from '../shared/ui/keybindings.js';
import { clipboardPayload } from '../shared/ui/clipboard.js';
import { warn as logWarn } from './log.js';

const MAX_RESULTS = 12;

const searchText = action => `${action.title} ${action.description} ${action.id}`;

// Text goes through a text node rather than innerHTML: action titles are ours,
// but the query is user input and must never be able to inject markup.
function highlight(text, positions) {
  const fragment = document.createDocumentFragment();
  const marks = new Set(positions);
  [...text].forEach((char, index) => {
    if (marks.has(index)) {
      const mark = document.createElement('mark');
      mark.textContent = char;
      fragment.appendChild(mark);
    } else {
      fragment.appendChild(document.createTextNode(char));
    }
  });
  return fragment;
}

export class CommandPalette {
  /**
   * @param {object} options
   * @param {Map<string, object>} options.bindings actionId -> key spec
   * @param {(actionId: string) => void} options.onRun
   */
  constructor({ bindings, onRun }) {
    this.bindings = bindings;
    this.onRun = onRun;
    this.actions = actionsForSurface('gui');
    this.results = [];
    this.index = 0;
    this.open = false;
    this.root = null;
    this.input = null;
    this.list = null;
    this.lastFocus = null;
  }

  mount() {
    if (this.root) return;
    const root = document.createElement('div');
    root.className = 'command-palette';
    root.hidden = true;
    // A modal dialog: screen readers should treat the rest of the app as
    // inert while it is open, and announce the list as it filters.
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
        <div class="command-palette-footer">
          <span>↑↓ Navigate</span><span>↵ Run</span><span>Esc Close</span>
        </div>
      </div>`;
    document.body.appendChild(root);

    this.root = root;
    this.input = root.querySelector('.command-palette-input');
    this.list = root.querySelector('.command-palette-list');

    this.input.addEventListener('input', () => this.filter(this.input.value));
    this.input.addEventListener('keydown', e => this.onKeydown(e));
    root.querySelector('[data-palette-close]').addEventListener('click', () => this.close());
    this.list.addEventListener('click', e => {
      const item = e.target.closest('[data-action-id]');
      if (item) this.run(item.dataset.actionId);
    });
  }

  toggle() {
    if (this.open) this.close();
    else this.show();
  }

  show() {
    this.mount();
    // Remember where focus came from so closing returns it, rather than
    // dumping keyboard users at the top of the document.
    this.lastFocus = document.activeElement;
    this.open = true;
    this.root.hidden = false;
    this.input.value = '';
    this.filter('');
    this.input.focus();
  }

  close() {
    if (!this.root) return;
    this.open = false;
    this.root.hidden = true;
    if (this.lastFocus?.isConnected) this.lastFocus.focus();
    this.lastFocus = null;
  }

  filter(query) {
    this.results = fuzzyFilter(query ?? '', this.actions, searchText).slice(0, MAX_RESULTS);
    this.index = 0;
    this.render();
  }

  render() {
    this.list.textContent = '';
    if (this.results.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'command-palette-empty';
      empty.textContent = 'No matching action';
      this.list.appendChild(empty);
      return;
    }

    this.results.forEach((result, i) => {
      const action = result.item;
      const item = document.createElement('li');
      item.className = 'command-palette-item';
      item.dataset.actionId = action.id;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(i === this.index));
      item.classList.toggle('selected', i === this.index);

      const title = document.createElement('span');
      title.className = 'command-palette-title';
      // Positions index into the combined search text, whose first field is the
      // title, so only the in-range ones apply to it.
      title.appendChild(highlight(action.title, result.positions.filter(p => p < action.title.length)));

      const description = document.createElement('span');
      description.className = 'command-palette-description';
      description.textContent = action.description;

      const key = document.createElement('kbd');
      key.className = 'command-palette-key';
      key.textContent = formatKeySpec(this.bindings?.get(action.id)) || action.defaultKey || '';

      item.append(title, description, key);
      this.list.appendChild(item);
    });
  }

  move(step) {
    if (this.results.length === 0) return;
    this.index = Math.max(0, Math.min(this.results.length - 1, this.index + step));
    this.render();
    this.list.children[this.index]?.scrollIntoView({ block: 'nearest' });
  }

  onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.move(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const action = this.results[this.index]?.item;
      if (action) this.run(action.id);
    }
  }

  run(actionId) {
    this.close();
    try {
      this.onRun(actionId);
    } catch (error) {
      logWarn(`Command palette action "${actionId}" failed:`, error);
    }
  }
}

/**
 * Per-view help overlay. Scoped to the active view, because a global help page
 * makes the reader search for the three keys that apply right now.
 */
export class HelpOverlay {
  constructor({ bindings }) {
    this.bindings = bindings;
    this.root = null;
    this.open = false;
    this.lastFocus = null;
  }

  mount() {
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
    root.querySelectorAll('[data-help-close]').forEach(el => {
      el.addEventListener('click', () => this.close());
    });
  }

  toggle(scope = 'menu') {
    if (this.open) this.close();
    else this.show(scope);
  }

  show(scope = 'menu') {
    this.mount();
    const body = this.root.querySelector('.help-overlay-body');
    body.textContent = '';

    const actions = actionsForScope(scope, 'gui').filter(a => a.defaultKey);
    for (const category of [...new Set(actions.map(a => a.category))]) {
      const heading = document.createElement('h3');
      heading.className = 'help-overlay-category';
      heading.textContent = category;
      body.appendChild(heading);

      const table = document.createElement('dl');
      table.className = 'help-overlay-list';
      for (const action of actions.filter(a => a.category === category)) {
        const key = document.createElement('dt');
        const kbd = document.createElement('kbd');
        kbd.textContent = formatKeySpec(this.bindings?.get(action.id)) || action.defaultKey;
        key.appendChild(kbd);
        const label = document.createElement('dd');
        label.textContent = `${action.title} — ${action.description}`;
        table.append(key, label);
      }
      body.appendChild(table);
    }

    this.lastFocus = document.activeElement;
    this.open = true;
    this.root.hidden = false;
    this.root.querySelector('.help-overlay-panel').focus();
  }

  close() {
    if (!this.root) return;
    this.open = false;
    this.root.hidden = true;
    if (this.lastFocus?.isConnected) this.lastFocus.focus();
    this.lastFocus = null;
  }
}

/**
 * Copy text to the clipboard. The GUI has a real local clipboard, so unlike the
 * TUI there is no need for the OSC 52 detour — but the payload is rendered by
 * the same shared helper so both frontends produce identical text.
 *
 * @returns {Promise<boolean>}
 */
export async function copyToClipboard(item) {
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
