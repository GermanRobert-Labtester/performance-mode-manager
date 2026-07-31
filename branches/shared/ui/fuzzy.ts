// Subsequence fuzzy matching for the command palette, help overlay and search.
//
// The needle matches if its characters appear in the haystack in order, but not
// necessarily adjacently: "zra" matches "Toggle zram analytics". Scoring then
// decides which of several matches the user most likely meant.
//
// Pure — no I/O, no DOM, no escape sequences. Both frontends share it.

// Scoring weights. The ordering between these matters more than the absolute
// values: a consecutive run should beat a word-boundary hit, which should beat a
// bare mid-word hit, and an early match breaks ties between otherwise equal ones.
const SCORE_BASE = 1; // any matched character
const SCORE_CONSECUTIVE = 8; // directly follows the previous match
const SCORE_BOUNDARY = 4; // starts a word
const SCORE_LEADING_PENALTY = 0.1; // per character skipped before the first match

const BOUNDARY_BEFORE = new Set([' ', '-', '_', '.', '/', ':', '\t']);

function isBoundary(chars: readonly string[], index: number): boolean {
  if (index === 0) return true;
  return BOUNDARY_BEFORE.has(chars[index - 1]);
}

/**
 * Match `needle` against `haystack` as a subsequence.
 *
 * @returns {{ score: number, positions: number[] } | null} `null` when the
 *   needle is not a subsequence, so callers can filter on truthiness.
 */
export interface FuzzyMatch {
  score: number;
  positions: number[];
}

function findNextChar(lowerTarget: readonly string[], queryChar: string, cursor: number): number {
  for (let i = cursor; i < lowerTarget.length; i++) {
    if (lowerTarget[i] === queryChar) return i;
  }
  return -1;
}

function scoreMatch(
  queryChars: readonly string[],
  targetChars: readonly string[],
  lowerTarget: readonly string[],
): FuzzyMatch | null {
  const positions: number[] = [];
  let score = 0;
  let cursor = 0;

  for (const queryChar of queryChars) {
    const found = findNextChar(lowerTarget, queryChar, cursor);
    if (found === -1) return null;

    score += SCORE_BASE;
    const previous: number | undefined = positions[positions.length - 1];
    if (previous !== undefined && found === previous + 1) score += SCORE_CONSECUTIVE;
    if (isBoundary(targetChars, found)) score += SCORE_BOUNDARY;

    positions.push(found);
    cursor = found + 1;
  }

  // Nudge earlier matches ahead of later ones without letting a long haystack
  // drive the score negative.
  score -= Math.min(positions[0]! * SCORE_LEADING_PENALTY, SCORE_BASE);
  return { score, positions };
}

export function fuzzyMatch(needle: unknown, haystack: unknown): FuzzyMatch | null {
  const target = typeof haystack === 'string' ? haystack : '';
  const query = typeof needle === 'string' ? needle : '';

  // An empty needle matches everything at a neutral score. This is what makes an
  // empty palette input list every action instead of nothing.
  if (query === '') return { score: 0, positions: [] };
  if (target === '') return null;

  // Spread rather than split('') so astral-plane characters stay whole; the
  // positions we report are then code-point indices, consistent for callers that
  // slice the same way for highlighting.
  const targetChars = [...target];
  const queryChars = [...query.toLowerCase()];
  if (queryChars.length > targetChars.length) return null;
  return scoreMatch(queryChars, targetChars, [...target.toLowerCase()]);
}

/**
 * Filter and rank `items` by how well `keyFn(item)` matches `needle`.
 *
 * An empty needle returns every item at score 0 in input order. Ties preserve
 * input order (Array.prototype.sort is stable), so a registry's own priority
 * ordering survives into the palette.
 *
 * @returns {{ item: unknown, score: number, positions: number[] }[]}
 */
export interface FuzzyHit<T> extends FuzzyMatch {
  item: T;
}

export function fuzzyFilter<T>(
  needle: unknown,
  items: readonly T[] | null | undefined,
  keyFn: (item: T) => unknown,
): FuzzyHit<T>[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const scored: FuzzyHit<T>[] = [];
  for (const item of items) {
    const match = fuzzyMatch(needle, keyFn(item));
    if (match) scored.push({ item, score: match.score, positions: match.positions });
  }

  return scored.sort((a, b) => b.score - a.score);
}
