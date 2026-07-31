// GUI command palette (Ctrl+K) and help overlay (?).
// Both are views of the shared action registry, so the frontends cannot drift.

import { fuzzyFilter, type FuzzyHit } from '../shared/ui/fuzzy.js';
import {
  actionById,
  actionsForScope,
  actionsForSurface,
  type ActionDefinition,
  type ActionScope,
} from '../shared/ui/action-registry.js';
import { formatKeySpec, type KeySpec } from '../shared/ui/keybindings.js';
import { clipboardPayload } from '../shared/ui/clipboard.js';
import { SEARCH_CATEGORIES, type SearchCategory } from '../shared/ui/search-index.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue } from './renderer-contracts.js';
import { warn as logWarn } from './log.js';

export const MAX_RESULTS = 12;
const MAX_SEARCH_GROUPS = 32;
const MAX_GROUP_RESULTS = 100;

interface LiveSearchItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly category: SearchCategory;
  readonly actionId: string;
}

export interface LiveSearchGroup {
  readonly category: SearchCategory;
  readonly results: readonly FuzzyHit<LiveSearchItem>[];
}

export interface PaletteResult {
  readonly item: Readonly<ActionDefinition> | LiveSearchItem;
  readonly score: number;
  readonly positions: readonly number[];
  readonly group: SearchCategory | null;
}

export interface CommandPaletteOptions {
  readonly bindings: ReadonlyMap<string, KeySpec>;
  readonly onRun: (actionId: string) => void;
  readonly search?: ((query: string) => unknown | Promise<unknown>) | null;
}

export interface HelpOverlayOptions {
  readonly bindings: ReadonlyMap<string, KeySpec>;
}

export const GUI_ACTION_IDS = new Set(actionsForSurface('gui').map(action => action.id));

export function searchText(action: Readonly<ActionDefinition>): string {
  return `${action.title} ${action.description} ${action.id}`;
}

function isSearchCategory(value: unknown): value is SearchCategory {
  return typeof value === 'string' && SEARCH_CATEGORIES.some(category => category === value);
}

export function positions(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 256).flatMap((candidate) =>
    Number.isSafeInteger(candidate) && Number(candidate) >= 0 && Number(candidate) <= 4096
      ? [Number(candidate)]
      : []);
}

function finiteScore(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseLiveSearchResult(
  rawResult: unknown,
  groupCategory: SearchCategory,
): FuzzyHit<LiveSearchItem> | null {
  if (!isJsonObject(rawResult) || !isJsonObject(rawResult.item)) return null;
  const id = textValue(rawResult.item.id, 500);
  const title = textValue(rawResult.item.title, 500);
  const subtitle = typeof rawResult.item.subtitle === 'string'
    ? rawResult.item.subtitle.slice(0, 2000)
    : '';
  const actionId = rawResult.item.actionId;
  if (!id || !title || typeof actionId !== 'string' || !GUI_ACTION_IDS.has(actionId)) return null;
  return {
    item: { id, title, subtitle, category: groupCategory, actionId },
    score: finiteScore(rawResult.score),
    positions: positions(rawResult.positions),
  };
}

function parseLiveSearchGroup(candidate: unknown): LiveSearchGroup | null {
  if (!isJsonObject(candidate)) return null;
  if (!isSearchCategory(candidate.category) || candidate.category === 'Actions') return null;
  if (!Array.isArray(candidate.results)) return null;
  const groupCategory = candidate.category;
  const results = candidate.results.slice(0, MAX_GROUP_RESULTS).flatMap((rawResult) => {
    const parsed = parseLiveSearchResult(rawResult, groupCategory);
    return parsed ? [parsed] : [];
  });
  return results.length > 0 ? { category: groupCategory, results } : null;
}

export function parseGlobalSearchResponse(value: unknown): LiveSearchGroup[] {
  if (!isJsonObject(value) || value.success !== true || !Array.isArray(value.groups)) return [];
  return value.groups.slice(0, MAX_SEARCH_GROUPS).flatMap((candidate) => {
    const group = parseLiveSearchGroup(candidate);
    return group ? [group] : [];
  });
}

// Text goes through text nodes: action titles are ours, but search text and
// provider rows still must not be able to inject markup.
export function highlight(text: string, markedPositions: readonly number[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const marks = new Set(markedPositions);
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

