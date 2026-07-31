import { fuzzyFilter } from './fuzzy.js';

export const SEARCH_CATEGORIES = Object.freeze([
  'Actions', 'Processes', 'Services', 'Kernel', 'Journal', 'Firmware',
  'Memory', 'Security', 'Linux-wide', 'Linux Deep', 'Linux V3', 'Linux V4', 'Linux V5', 'Linux V6', 'Linux V7',
] as const);

export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];

export interface SearchProvider {
  category: string;
  load(): Promise<unknown>;
}

export interface SearchRow {
  id: string;
  title: string;
  subtitle: string;
  keywords: string | null;
  category: SearchCategory;
  data: unknown;
}

export interface SearchGroup {
  category: SearchCategory;
  bestScore: number;
  truncated: boolean;
  hidden: number;
  results: ReturnType<typeof fuzzyFilter<SearchRow>>;
}

export interface SearchResult {
  groups: SearchGroup[];
  total: number;
}

export interface SearchIndex {
  search(query: string, options?: { limit?: number }): Promise<SearchResult>;
  invalidate(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isSearchCategory(value: unknown): value is SearchCategory {
  return typeof value === 'string' && SEARCH_CATEGORIES.some(category => category === value);
}

export function searchText(row: SearchRow): string {
  if (row.keywords) return row.keywords;
  return row.subtitle ? `${row.title} ${row.subtitle}` : row.title;
}

export function normalizeRow(row: unknown, category: SearchCategory): SearchRow | null {
  if (!isRecord(row)) return null;
  if (typeof row.title !== 'string' || row.title === '') return null;
  return {
    id: typeof row.id === 'string' ? row.id : row.title,
    title: row.title,
    subtitle: typeof row.subtitle === 'string' ? row.subtitle : '',
    keywords: typeof row.keywords === 'string' ? row.keywords : null,
    category,
    data: row.data ?? null,
  };
}
