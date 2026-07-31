// Validator for the global search query.
//
// The renderer sends one string. That string reaches a fuzzy subsequence
// matcher which runs over every row in the index, so the risk here is not
// injection — nothing is interpolated into a shell or a query language — but
// cost: the matcher's work scales with the query length times the row count,
// and the renderer is the one place a caller could hand over a megabyte of
// text and make the main process chew on it.

// Long enough for any real query (the longest kernel parameter name in
// KNOWN_KERNEL_PARAMS is well under this), short enough to be uninteresting as
// a denial-of-service.
const MAX_QUERY_LENGTH = 128;

/**
 * @param {unknown} value
 * @returns {string | null} the query, or `null` when it is unusable. An empty
 *   string is a *valid* query — it means "list everything" — so callers must
 *   check for `null` rather than falsiness.
 */
export function asSearchQuery(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.length > MAX_QUERY_LENGTH) return null;
  return value;
}

export default asSearchQuery;
