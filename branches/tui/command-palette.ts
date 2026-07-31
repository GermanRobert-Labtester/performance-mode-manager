// TUI command palette, help overlay and hotkey hints.
//
// All three are views of the shared action registry, so a new screen becomes
// discoverable everywhere at once by adding one entry to that registry.
//
// Rendering only. The palette returns the id of the chosen action and lets the
// caller run it, so this module never needs to know what any action does.

import { fuzzyFilter } from '../shared/ui/fuzzy.js';
import { actionsForScope, actionById, type ActionDefinition } from '../shared/ui/action-registry.js';
import { parseNaturalLanguage } from '../shared/qol/nl-command-parser.js';
import { formatKeySpec, type KeySpec } from '../shared/ui/keybindings.js';
import type { SearchGroup, SearchIndex } from '../shared/ui/search-index.js';
import { runKeySession, type KeySessionHost } from './raw-session.js';
import type { TuiTheme } from './themes.js';
import {
  type PaletteItem,
  type PaletteRow,
  type PaletteState,
  detailOf,
  defaultKeyOf,
  navActionIdOf,
  renderHints,
  renderHelpOverlay,
  renderPaletteFrame,
} from './command-palette-render.js';

export type { PaletteItem, PaletteRow };
export { renderHints, renderHelpOverlay };

const MAX_VISIBLE = 10;

type Bindings = Map<string, KeySpec> | null | undefined;

/** What the palette needs from PerformanceModeTUI (duck-typed host). */
export interface PaletteHost extends KeySessionHost {
  theme: TuiTheme;
  screenReaderMode?: boolean;
  clear(): void;
  ask(prompt: string): Promise<unknown>;
  sanitizeInput(value: unknown): string;
  showError(message: string): void;
}

const searchText = (action: Readonly<ActionDefinition>): string =>
  `${action.title} ${action.description} ${action.id}`;

/**
 * Filter the actions available in `scope` by `query`.
 * Exported for testing: this is the palette's real logic.
 */
export function paletteResults(scope: unknown, query: string): PaletteRow[] {
  const actions = actionsForScope(scope, 'tui');
  const fuzzy: PaletteRow[] = fuzzyFilter(query, actions, searchText);
  if (!query?.trim()) return fuzzy;
  const nl = parseNaturalLanguage(query);
  const seen = new Set(fuzzy.map(r => r.item.id));
  const nlResults: PaletteRow[] = [];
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
 * Actions always lead; live-row order is preserved within their block.
 */
export function mergeSearchGroups(
  actionResults: readonly PaletteRow[],
  groups: readonly SearchGroup[] | null | undefined,
): PaletteRow[] {
  const merged: PaletteRow[] = [...actionResults];
  for (const group of groups ?? []) {
    for (const result of group.results) {
      merged.push({ ...result, category: group.category });
    }
  }
  return merged;
}

type PaletteRuntime = {
  tui: PaletteHost;
  scope: unknown;
  bindings: Bindings;
  searchIndex?: SearchIndex;
  state: PaletteState;
  open: boolean;
  generation: number;
  chosen: string | null;
};

function requestSearch(rt: PaletteRuntime): void {
  const { state, searchIndex, tui, bindings } = rt;
  if (!searchIndex || !state.query.trim()) {
    state.groups = [];
    return;
  }
  const mine = ++rt.generation;
  searchIndex.search(state.query).then(({ groups }) => {
    if (mine !== rt.generation || !rt.open) return;
    state.groups = groups.filter(group => group.category !== 'Actions');
    state.results = mergeSearchGroups(state.actions, state.groups);
    state.index = Math.min(state.index, state.results.length - 1);
    renderPaletteFrame(() => tui.clear(), state, bindings, tui.theme, MAX_VISIBLE);
  }).catch(() => {
    // Index degrades per-provider; action list already on screen is fine.
  });
}

function setQuery(rt: PaletteRuntime, query: string): void {
  rt.state.query = query;
  rt.state.actions = paletteResults(rt.scope, query);
  rt.state.results = mergeSearchGroups(rt.state.actions, rt.state.groups);
  rt.state.index = 0;
  requestSearch(rt);
}

function handlePaletteKey(rt: PaletteRuntime, key: { name?: string; ctrl?: unknown }): boolean {
  if (key.name === 'escape' || key.name === 'ctrl-c') {
    rt.open = false;
    return false;
  }
  if (key.name === 'return') {
    const selected = rt.state.results[rt.state.index]?.item;
    rt.open = false;
    rt.chosen = navActionIdOf(selected) ?? selected?.id ?? null;
    return false;
  }

  if (key.name === 'up' || key.name === 'ctrl-p') {
    rt.state.index = Math.max(0, rt.state.index - 1);
  } else if (key.name === 'down' || key.name === 'ctrl-n') {
    rt.state.index = Math.min(rt.state.results.length - 1, rt.state.index + 1);
  } else if (key.name === 'backspace') {
    setQuery(rt, rt.state.query.slice(0, -1));
  } else if (key.name?.length === 1 && !key.ctrl) {
    setQuery(rt, rt.state.query + key.name);
  } else {
    return true;
  }

  renderPaletteFrame(() => rt.tui.clear(), rt.state, rt.bindings, rt.tui.theme, MAX_VISIBLE);
  return true;
}

export async function openCommandPalette(
  tui: PaletteHost,
  scope: unknown,
  bindings: Bindings,
  { searchIndex }: { searchIndex?: SearchIndex } = {},
): Promise<string | null> {
  if (!process.stdin.isTTY || tui.screenReaderMode) return null;

  const initialActions = paletteResults(scope, '');
  const rt: PaletteRuntime = {
    tui,
    scope,
    bindings,
    searchIndex,
    state: {
      query: '', index: 0, actions: initialActions, groups: [], results: initialActions,
    },
    open: true,
    generation: 0,
    chosen: null,
  };

  renderPaletteFrame(() => tui.clear(), rt.state, bindings, tui.theme, MAX_VISIBLE);
  await runKeySession(tui, (key) => handlePaletteKey(rt, key));
  return rt.chosen;
}

/**
 * ':' command mode — the palette's no-raw-mode twin.
 */
export async function runCommandPrompt(
  tui: PaletteHost,
  scope: unknown,
  bindings: Bindings,
): Promise<string | null> {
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
    const key = formatKeySpec(bindings?.get(action.id)) || defaultKeyOf(action) || '';
    console.log(`  ${accent}${index + 1}${reset}. ${action.title} ${dim}${key ? `[${key}] ` : ''}— ${detailOf(action)}${reset}`);
  });

  const pick = tui.sanitizeInput(await tui.ask(`\n${dim}Number (Enter to cancel): ${reset}`) ?? '');
  if (!/^\d+$/.test(pick)) return null;
  return shortlist[parseInt(pick, 10) - 1]?.item?.id ?? null;
}
