// Rendering helpers for the command palette / help overlay.
import { actionsForScope, hintsForScope, type ActionDefinition } from '../shared/ui/action-registry.js';
import { formatKeySpec, type KeySpec } from '../shared/ui/keybindings.js';
import type { SearchCategory, SearchRow } from '../shared/ui/search-index.js';
import type { TuiTheme } from './themes.js';

export type PaletteItem = Readonly<ActionDefinition> | SearchRow;

export interface PaletteRow {
  item: PaletteItem;
  score: number;
  positions: number[];
  category?: SearchCategory;
  nl?: boolean;
}

type Bindings = Map<string, KeySpec> | null | undefined;

export const detailOf = (item: PaletteItem): string =>
  'description' in item ? item.description : item.subtitle;

export const defaultKeyOf = (item: PaletteItem): string | null =>
  'defaultKey' in item ? item.defaultKey ?? null : null;

export function navActionIdOf(item: PaletteItem | undefined): string | null {
  const data: unknown = item && 'data' in item ? item.data : undefined;
  if (typeof data !== 'object' || data === null) return null;
  const nav: unknown = Reflect.get(data, 'navActionId');
  return typeof nav === 'string' ? nav : null;
}

export function renderRow(
  action: PaletteItem,
  keyLabel: string,
  selected: boolean,
  theme: TuiTheme,
  width: number,
): string {
  const { bold, dim, reset, primary, accent } = theme;
  const marker = selected ? `${primary}${bold}❯${reset} ` : '  ';
  const key = keyLabel ? `${accent}${keyLabel.padEnd(7)}${reset}` : ' '.repeat(7);
  const title = selected ? `${bold}${action.title}${reset}` : action.title;
  const room = Math.max(10, width - 12 - action.title.length);
  const detail = detailOf(action) ?? '';
  const description = detail.length > room
    ? `${detail.slice(0, Math.max(0, room - 1))}…`
    : detail;
  return `${marker}${key} ${title} ${dim}${description}${reset}`;
}

export function renderHints(
  scope: unknown,
  theme: TuiTheme,
  bindings: Bindings,
  limit = 4,
): string {
  const actions = hintsForScope(scope, 'tui', limit);
  if (actions.length === 0) return '';
  const { dim, reset, accent } = theme;
  const parts = actions.map(action => {
    const key = formatKeySpec(bindings?.get(action.id)) || action.defaultKey;
    return `${dim}[${reset}${accent}${key}${reset}${dim}]${reset} ${dim}${action.title}${reset}`;
  });
  return parts.join(`${dim} · ${reset}`);
}

export function renderHelpOverlay(
  scope: string,
  theme: TuiTheme,
  bindings: Bindings,
): string[] {
  const { bold, dim, reset, primary } = theme;
  const actions = actionsForScope(scope, 'tui');
  const lines = [
    `${primary}╭─────────────────────────────────────────────────────────────────${reset}`,
    `│ ${bold}📖 HELP — ${scope.toUpperCase()}${reset} ${dim}(? or Esc to close)${reset}`,
    `├─────────────────────────────────────────────────────────────────${reset}`,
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

export type PaletteState = {
  query: string;
  index: number;
  actions: PaletteRow[];
  groups: import('../shared/ui/search-index.js').SearchGroup[];
  results: PaletteRow[];
};

export function renderPaletteFrame(
  clear: () => void,
  state: PaletteState,
  bindings: Bindings,
  theme: TuiTheme,
  maxVisible: number,
): void {
  const { bold, dim, reset, primary, accent } = theme;
  const width = Math.max(40, Math.min(process.stdout.columns || 80, 100));

  clear();
  const lines = [
    `${primary}╭${'─'.repeat(width - 2)}╮${reset}`,
    `${primary}│${reset} ${bold}⌘ Command Palette${reset} ${dim}(Esc to close · ↑↓ to move · Enter to run)${reset}`,
    `${primary}│${reset} ${accent}❯${reset} ${state.query}${bold}▌${reset}`,
    `${primary}├${'─'.repeat(width - 2)}┤${reset}`,
  ];

  if (state.results.length === 0) {
    lines.push(`${primary}│${reset} ${dim}No matching action for "${state.query}"${reset}`);
  } else {
    appendResultRows({ lines, state, bindings, theme, width, maxVisible, primary, dim, reset });
  }

  lines.push(`${primary}╰${'─'.repeat(width - 2)}╯${reset}`);
  lines.forEach(line => console.log(line));
}

type AppendResultRowsOpts = {
  lines: string[];
  state: PaletteState;
  bindings: Bindings;
  theme: TuiTheme;
  width: number;
  maxVisible: number;
  primary: string;
  dim: string;
  reset: string;
};

function appendResultRows(opts: AppendResultRowsOpts): void {
  const { lines, state, bindings, theme, width, maxVisible, primary, dim, reset } = opts;
  const start = Math.max(0, Math.min(state.index - maxVisible + 1, state.results.length - maxVisible));
  const visible = state.results.slice(Math.max(0, start), Math.max(0, start) + maxVisible);
  let heading: string | null = null;
  visible.forEach((result, offset) => {
    const action = result.item;
    if (result.category && result.category !== heading) {
      heading = result.category;
      lines.push(`${primary}│${reset} ${dim}── ${heading} ──${reset}`);
    }
    const key = result.category
      ? ''
      : (formatKeySpec(bindings?.get(action.id)) || defaultKeyOf(action) || '');
    lines.push(
      `${primary}│${reset} ${renderRow(action, key, Math.max(0, start) + offset === state.index, theme, width)}`,
    );
  });
  if (state.results.length > maxVisible) {
    lines.push(
      `${primary}│${reset} ${dim}… ${state.results.length - maxVisible} more — keep typing to narrow${reset}`,
    );
  }
}
