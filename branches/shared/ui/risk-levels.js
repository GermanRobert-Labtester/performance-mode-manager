// One risk vocabulary for both frontends.
//
// The GUI dialog and the TUI prompt are rendered by separate code from the same
// profile data, which works right up until someone edits one of them. The level,
// its wording and the token it paints with live here so the two cannot drift
// apart on what "extreme performance" costs you.
//
// The label is text, deliberately. The app ships monochrome, no-color and
// colour-blind-safe themes, and roughly one man in twelve cannot reliably tell
// the warning token from the danger one — so the colour is the reinforcement
// and "[HIGH RISK]" is the message.

/**
 * `rank` exists so "at least medium" is answerable. Comparing the ids as
 * strings would put 'high' before 'low', which is exactly backwards.
 */
export const RISK_LEVELS = Object.freeze({
  low: Object.freeze({ id: 'low', rank: 1, label: '[LOW RISK]', cssVar: 'var(--success)', tuiToken: 'success' }),
  medium: Object.freeze({ id: 'medium', rank: 2, label: '[MEDIUM RISK]', cssVar: 'var(--warning)', tuiToken: 'warning' }),
  // The two vocabularies genuinely differ here: the GUI has a `--danger`
  // custom property, while the TUI's semantic key is `error` (`theme.danger`
  // exists, but only as an alias of it). Naming the real key on each side keeps
  // both honest — an alias is not something to build a contract on.
  high: Object.freeze({ id: 'high', rank: 3, label: '[HIGH RISK]', cssVar: 'var(--danger)', tuiToken: 'error' })
});

/**
 * Which profiles are which. Only profiles that ask for confirmation need an
 * entry; everything else never reaches a risk modal.
 */
const PROFILE_RISK = Object.freeze({
  'extreme-performance': 'high'
});

/**
 * @param {string} profileKey
 * @returns {'low' | 'medium' | 'high'} Unknown profiles are high, not low.
 *   Failing closed is the only safe default here: a profile that reached a
 *   confirmation dialog is by definition one someone thought worth confirming,
 *   and a missing entry must not quietly downgrade it to "[LOW RISK]".
 */
export function riskLevelFor(profileKey) {
  return PROFILE_RISK[profileKey] ?? 'high';
}

/** The text label — the part that survives with no colour at all. */
export function formatRiskLabel(level) {
  return (RISK_LEVELS[level] ?? RISK_LEVELS.high).label;
}

/** The GUI's semantic token, as a ready-to-use `var(--…)`. */
export function riskCssVar(level) {
  return (RISK_LEVELS[level] ?? RISK_LEVELS.high).cssVar;
}

/** The TUI's semantic token — a SEMANTIC_KEYS name, not an escape sequence. */
export function riskTuiToken(level) {
  return (RISK_LEVELS[level] ?? RISK_LEVELS.high).tuiToken;
}

export default RISK_LEVELS;
