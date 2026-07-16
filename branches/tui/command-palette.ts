// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI command palette, help overlay and hotkey hints.
//
// All three are views of the shared action registry, so a new screen becomes
// discoverable everywhere at once by adding one entry to that registry — rather
// than editing printMenu(), showHelp() and handleMenuChoice() by hand and hoping
// they stay in agreement.
//
// Rendering only. The palette returns the id of the chosen action and lets the
// caller run it, so this module never needs to know what any action does.

import { fuzzyFilter } from '../shared/ui/fuzzy.js';
import { actionsForScope, hintsForScope, actionById } from '../shared/ui/action-registry.js';
import { parseNaturalLanguage } from '../shared/qol/nl-command-parser.js';
import { formatKeySpec } from '../shared/ui/keybindings.js';
import { runKeySession } from './raw-session.js';

const MAX_VISIBLE = 10;

// The palette matches against title, description and id at once, so "zram"
// finds an action whose title never says zram but whose description does.
const searchText = action => `${action.title} ${action.description} ${action.id}`;

/**
 * One line per action: its key, title and description.
 * `selected` inverts the row rather than recoloring it, so the marker survives
 * on no-color and 16-color terminals.
 */
function renderRow(action, keyLabel, selected, theme, width) {
  const { bold, dim, reset, primary, accent } = theme;
  const marker = selected ? `${primary}${bold}❯${reset} ` : '  ';
  const key = keyLabel ? `${accent}${keyLabel.padEnd(7)}${reset}` : ' '.repeat(7);
  const title = selected ? `${bold}${action.title}${reset}` : action.title;
  const room = Math.max(10, width - 12 - action.title.length);
  // Registry actions carry a description; search rows carry a subtitle. Both
  // are the same thing to this function: the dim text after the title.
  const detail = action.description ?? action.subtitle ?? '';
  const description = detail.length > room
    ? `${detail.slice(0, Math.max(0, room - 1))}…`
    : detail;
  return `${marker}${key} ${title} ${dim}${description}${reset}`;
}

/**
 * Contextual hotkey hints for the status bar — the 3-4 most relevant keys for
 * the current view, so the interface teaches itself instead of needing a manual.
 *
 * @returns {string} '' when the scope has nothing to offer, so callers can skip
 *   drawing an empty bar.
 */
export function renderHints(scope, theme, bindings, limit = 4) {
  const actions = hintsForScope(scope, 'tui', limit);
  if (actions.length === 0) return '';
  const { dim, reset, accent } = theme;
  const parts = actions.map(action => {
    const key = formatKeySpec(bindings?.get(action.id)) || action.defaultKey;
    return `${dim}[${reset}${accent}${key}${reset}${dim}]${reset} ${dim}${action.title}${reset}`;
  });
  return parts.join(`${dim} · ${reset}`);
}

/**
 * Per-view help: every action reachable from `scope`, grouped by category.
 * Narrower than one global help page precisely because it only shows what is
 * pressable right now.
 *
 * @returns {string[]} lines, ready to print.
 */
export function renderHelpOverlay(scope, theme, bindings) {
  const { bold, dim, reset, primary } = theme;
  const actions = actionsForScope(scope, 'tui');
  const lines = [
    `${primary}╭─────────────────────────────────────────────────────────────────${reset}`,
    `│ ${bold}📖 HELP — ${scope.toUpperCase()}${reset} ${dim}(? or Esc to close)${reset}`,
    `├─────────────────────────────────────────────────────────────────${reset}`
  ];

  const categories = [...new Set(actions.map(a => a.category))];
  for (const category of categories) {
    lines.push(`│ ${bold}${category.toUpperCase()}:${reset}`);
    for (const action of actions.filter(a => a.category === category)) {
      const key = formatKeySpec(bindings?.get(action.id)) || action.defaultKey || '—';
      const aliases = action.aliases?.length ? ` / ${action.aliases.join(' / ')}` : '';
      lines.push(`│   ${dim}${(key + aliases).padEnd(12)}${reset} ${dim}—${reset} ${action.title} ${dim}${action.description}${reset}`);
    }
    lines.push('│');
  }

  lines.push(`╰─────────────────────────────────────────────────────────────────${reset}`);
  return lines;
}

function renderPalette(tui, state, bindings) {
  const theme = tui.theme;
  const { bold, dim, reset, primary, accent } = theme;
  const width = Math.max(40, Math.min(process.stdout.columns || 80, 100));

  tui.clear();
  const lines = [
    `${primary}╭${'─'.repeat(width - 2)}╮${reset}`,
    `${primary}│${reset} ${bold}⌘ Command Palette${reset} ${dim}(Esc to close · ↑↓ to move · Enter to run)${reset}`,
    `${primary}│${reset} ${accent}❯${reset} ${state.query}${bold}▌${reset}`,
    `${primary}├${'─'.repeat(width - 2)}┤${reset}`
  ];

  if (state.results.length === 0) {
    lines.push(`${primary}│${reset} ${dim}No matching action for "${state.query}"${reset}`);
  } else {
    // Scroll the window with the cursor so the selection is always on screen.
    const start = Math.max(0, Math.min(state.index - MAX_VISIBLE + 1, state.results.length - MAX_VISIBLE));
    const visible = state.results.slice(Math.max(0, start), Math.max(0, start) + MAX_VISIBLE);
    let heading = null;
    visible.forEach((result, offset) => {
      const action = result.item;
      // Live rows arrive already grouped; the heading is printed when the
      // category changes rather than per row, so scrolling through 40 journal
      // lines does not repeat "Journal" forty times.
      if (result.category && result.category !== heading) {
        heading = result.category;
        lines.push(`${primary}│${reset} ${dim}── ${heading} ──${reset}`);
      }
      const key = result.category ? '' : (formatKeySpec(bindings?.get(action.id)) || action.defaultKey || '');
      lines.push(`${primary}│${reset} ${renderRow(action, key, Math.max(0, start) + offset === state.index, theme, width)}`);
    });
    if (state.results.length > MAX_VISIBLE) {
      lines.push(`${primary}│${reset} ${dim}… ${state.results.length - MAX_VISIBLE} more — keep typing to narrow${reset}`);
    }
  }

  lines.push(`${primary}╰${'─'.repeat(width - 2)}╯${reset}`);
  lines.forEach(line => console.log(line));
}

/**
 * Filter the actions available in `scope` by `query`.
 * Exported for testing: this is the palette's real logic, and it is worth
 * testing without a TTY.
 */
export function paletteResults(scope, query) {
  const actions = actionsForScope(scope, 'tui');
  const fuzzy = fuzzyFilter(query, actions, searchText);
  if (!query?.trim()) return fuzzy;
  const nl = parseNaturalLanguage(query);
  const seen = new Set(fuzzy.map(r => r.item.id));
  const nlResults = [];
  for (const m of nl.matches) {
    const action = actionById(m.actionId);
    if (!action || seen.has(action.id)) continue;
    seen.add(action.id);
    nlResults.push({ item: action, score: m.score * 100, positions: [], nl: true });
  }
  const merged = [...fuzzy, ...nlResults].sort((a, b) => b.score - a.score);
  return merged.length ? merged : fuzzy;
}

/**
 * Fold global-search groups in underneath the action results.
 *
 * Actions always lead, whatever the live rows scored. The palette is a keyboard
 * tool before it is a search box, and Enter on the first row has always meant
 * "run the obvious action" — a journal line outscoring it must not take that
 * position out from under someone's fingers. Within the live rows the order
 * search() chose is kept as-is; it already ranked the categories.
 *
 * Exported for testing: the raw-mode overlay cannot be driven from a test, but
 * this merge can, and it is where the ordering bugs live.
 */
export function mergeSearchGroups(actionResults, groups) {
  const merged = [...actionResults];
  for (const group of groups ?? []) {
    for (const result of group.results) {
      merged.push({ ...result, category: group.category });
    }
  }
  return merged;
}

/**
 * Open the palette and resolve to the chosen action id, or null if dismissed.
 *
 * Requires raw mode, so it is unavailable on a non-TTY stdin (piped input, CI)
 * and in screen-reader mode, where a redrawing overlay is actively unhelpful.
 * Callers fall back to the ':' command prompt, which needs no raw mode at all.
 *
 * @returns {Promise<string | null>}
 */
export async function openCommandPalette(tui, scope, bindings, { searchIndex } = {}) {
  if (!process.stdin.isTTY || tui.screenReaderMode) return null;

  const state = { query: '', index: 0, actions: paletteResults(scope, ''), groups: [] };
  state.results = state.actions;
  let chosen = null;
  let open = true;

  // Only the newest query's results may land. Providers answer at different
  // speeds, so without this a slow reply to "i2" could overwrite the fast reply
  // to "i2c" and show the user results for a query they have already finished
  // typing.
  let generation = 0;

  function requestSearch() {
    if (!searchIndex || !state.query.trim()) {
      state.groups = [];
      return;
    }
    const mine = ++generation;
    searchIndex.search(state.query).then(({ groups }) => {
      if (mine !== generation || !open) return;
      state.groups = groups.filter(group => group.category !== 'Actions');
      state.results = mergeSearchGroups(state.actions, state.groups);
      // The cursor is left where it is rather than reset: the rows above it
      // have not moved, and yanking the selection back to the top because a
      // background load finished would be maddening.
      state.index = Math.min(state.index, state.results.length - 1);
      renderPalette(tui, state, bindings);
    }).catch(() => {
      // The index already degrades per-provider and warns; a failure that
      // reaches here means every source is gone, and the action list — which
      // is already on screen — is the honest answer.
    });
  }

  function setQuery(query) {
    state.query = query;
    state.actions = paletteResults(scope, query);
    // Rendered from the synchronous registry immediately; the live rows fold in
    // underneath whenever they arrive.
    state.results = mergeSearchGroups(state.actions, state.groups);
    state.index = 0;
    requestSearch();
  }

  renderPalette(tui, state, bindings);

  await runKeySession(tui, (key) => {
    if (key.name === 'escape' || key.name === 'ctrl-c') {
      open = false;
      return false;
    }

    if (key.name === 'return') {
      const selected = state.results[state.index]?.item;
      open = false;
      // A live row is not an action, so it resolves to the screen that owns it
      // — which is the point of the feature: the search tells you where the
      // answer lives instead of making you already know.
      chosen = selected?.data?.navActionId ?? selected?.id ?? null;
      return false;
    }

    if (key.name === 'up' || key.name === 'ctrl-p') {
      state.index = Math.max(0, state.index - 1);
    } else if (key.name === 'down' || key.name === 'ctrl-n') {
      state.index = Math.min(state.results.length - 1, state.index + 1);
    } else if (key.name === 'backspace') {
      setQuery(state.query.slice(0, -1));
    } else if (key.name?.length === 1 && !key.ctrl) {
      setQuery(state.query + key.name);
    } else {
      return true; // ignore keys the palette has no meaning for
    }

    renderPalette(tui, state, bindings);
    return true;
  });

  return chosen;
}

/**
 * ':' command mode — the palette's no-raw-mode twin.
 *
 * The TUI reads a line at a prompt, so this needs no input plumbing at all and
 * keeps working where the raw-mode palette cannot: over a pipe, in CI, and in
 * screen-reader mode.
 *
 * @returns {Promise<string | null>} the chosen action id.
 */
export async function runCommandPrompt(tui, scope, bindings) {
  const { dim, reset, accent, bold } = tui.theme;
  const query = tui.sanitizeInput(await tui.ask(`${accent}:${reset}`) ?? '');
  if (query === '') return null;

  const results = paletteResults(scope, query);
  if (results.length === 0) {
    tui.showError(`No action matches "${query}"`);
    return null;
  }
  if (results.length === 1) return results[0].item.id;

  console.log(`\n${bold}Matches for "${query}":${reset}`);
  const shortlist = results.slice(0, MAX_VISIBLE);
  shortlist.forEach((result, index) => {
    const action = result.item;
    const key = formatKeySpec(bindings?.get(action.id)) || action.defaultKey || '';
    console.log(`  ${accent}${index + 1}${reset}. ${action.title} ${dim}${key ? `[${key}] ` : ''}— ${action.description}${reset}`);
  });

  const pick = tui.sanitizeInput(await tui.ask(`\n${dim}Number (Enter to cancel): ${reset}`) ?? '');
  if (!/^\d+$/.test(pick)) return null;
  return shortlist[parseInt(pick, 10) - 1]?.item?.id ?? null;
}
