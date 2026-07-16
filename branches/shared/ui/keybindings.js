// Key specs, user keybinding overrides, and conflict detection.
//
// Validation here is deliberately NON-FATAL. A typo in a hand-edited config must
// never stop the app from starting: every problem produces a warning and falls
// back to the shipped default. The caller decides how to surface the warnings.
//
// Config file: ~/.config/performance-mode-manager/keybindings.json
//   { "monitor.open": "Ctrl+M", "app.quit": "q" }
//
// JSON rather than the originally-specified YAML: this repo ships exactly one
// runtime dependency (ps-tree) and a YAML parser is not worth a second.

const MODIFIERS = new Set(['ctrl', 'shift', 'alt']);

// A single printable character. Deliberately narrow — a key spec is one key, and
// anything longer is a typo we would rather reject loudly than half-honour.
const KEY_PATTERN = /^[A-Za-z0-9?:/.,;'"[\]\\`~!@#$%^&*()\-_=+<>|{}]$/;

/**
 * Parse 'Ctrl+K' into a normalized spec.
 *
 * Case is preserved on the key itself, because 'g' (top) and 'G' (bottom) are
 * different actions in vim vocabulary. Modifier names are case-insensitive.
 *
 * @returns {{ key: string, ctrl: boolean, shift: boolean, alt: boolean } | null}
 *   `null` on anything malformed.
 */
export function parseKeySpec(spec) {
  if (typeof spec !== 'string' || spec === '') return null;

  const parts = spec.split('+');
  const key = parts.pop();
  if (!KEY_PATTERN.test(key ?? '')) return null;

  const flags = { ctrl: false, shift: false, alt: false };
  for (const part of parts) {
    const name = part.toLowerCase().trim();
    if (!MODIFIERS.has(name)) return null;
    if (flags[name]) return null; // 'Ctrl+Ctrl+k' is a typo, not a key
    flags[name] = true;
  }

  // Case matters only for a bare key. 'g' (top) and 'G' (bottom) are different
  // actions, but 'Ctrl+K' and 'Ctrl+k' are the same physical chord — a terminal
  // sends 0x0B for both — so a modified key is normalized to lower case and the
  // two spellings compare equal.
  const modified = flags.ctrl || flags.alt;
  return {
    key: modified ? key.toLowerCase() : key,
    ctrl: flags.ctrl,
    shift: flags.shift,
    alt: flags.alt
  };
}

/** Canonical text for a spec — what the palette and help overlay display. */
export function formatKeySpec(spec) {
  if (!spec || typeof spec.key !== 'string') return '';
  const parts = [];
  if (spec.ctrl) parts.push('Ctrl');
  if (spec.shift) parts.push('Shift');
  if (spec.alt) parts.push('Alt');
  // A modified key reads better upper-cased ('Ctrl+K'); a bare key keeps its
  // case because 'g' and 'G' mean different things.
  parts.push(parts.length > 0 ? spec.key.toUpperCase() : spec.key);
  return parts.join('+');
}

export function keySpecEquals(a, b) {
  if (!a || !b) return false;
  return a.key === b.key && a.ctrl === b.ctrl && a.shift === b.shift && a.alt === b.alt;
}

// Two actions compete for a key only if a user could press it in the same place:
// their scopes must overlap (global overlaps everything) and so must the
// frontends that implement them.
function actionsCompete(a, b) {
  const scopesOverlap = a.scope === b.scope || a.scope === 'global' || b.scope === 'global';
  if (!scopesOverlap) return false;
  return a.surfaces.some(surface => b.surfaces.includes(surface));
}

function findConflict(action, spec, bindings, actionsById) {
  for (const [otherId, otherSpec] of bindings) {
    if (otherId === action.id) continue;
    if (!keySpecEquals(otherSpec, spec)) continue;
    const other = actionsById.get(otherId);
    if (other && actionsCompete(action, other)) return otherId;
  }
  return null;
}

/**
 * Merge user overrides onto the registry's defaults.
 *
 * Defaults are trusted (action-registry.test.js already proves they do not
 * self-conflict) and are not re-validated here. Each override is then applied in
 * config order against the live binding set.
 *
 * Overridden actions have their defaults lifted *before* any override is
 * applied, so swapping two keys ({monitor.open: 'g', nav.diagnostics: 'm'}) is
 * not mistaken for a collision with the very bindings being replaced.
 *
 * @returns {{ bindings: Map<string, object>, warnings: string[] }}
 */
export function resolveBindings(userConfig, actions) {
  const warnings = [];
  const bindings = new Map();
  const actionsById = new Map(actions.map(action => [action.id, action]));

  for (const action of actions) {
    const spec = parseKeySpec(action.defaultKey);
    if (spec) bindings.set(action.id, spec);
  }

  const isPlainObject = userConfig
    && typeof userConfig === 'object'
    && !Array.isArray(userConfig);
  if (!isPlainObject) return { bindings, warnings };

  const overrides = [];
  for (const [actionId, rawKey] of Object.entries(userConfig)) {
    const action = actionsById.get(actionId);
    if (!action) {
      warnings.push(`Keybinding for unknown action "${actionId}" ignored.`);
      continue;
    }
    if (typeof rawKey !== 'string') {
      warnings.push(`Keybinding for "${actionId}" must be a string; using the default instead.`);
      continue;
    }
    const spec = parseKeySpec(rawKey);
    if (!spec) {
      warnings.push(`Keybinding "${rawKey}" for "${actionId}" is not a valid key; using the default instead.`);
      continue;
    }
    overrides.push({ action, spec });
  }

  for (const { action } of overrides) bindings.delete(action.id);

  for (const { action, spec } of overrides) {
    const conflictId = findConflict(action, spec, bindings, actionsById);
    if (conflictId) {
      warnings.push(
        `Keybinding conflict: "${formatKeySpec(spec)}" is already bound to "${conflictId}"; `
        + `"${action.id}" falls back to its default.`
      );
      const fallback = parseKeySpec(action.defaultKey);
      // Only restore the default if it is actually free — re-adding a colliding
      // default would just move the conflict rather than resolve it.
      if (fallback && !findConflict(action, fallback, bindings, actionsById)) {
        bindings.set(action.id, fallback);
      }
      continue;
    }
    bindings.set(action.id, spec);
  }

  return { bindings, warnings };
}

/**
 * Resolve a pressed key to an action id within a scope.
 *
 * Aliases ('0' for quit) only apply while an action still uses its default
 * binding: once a user rebinds an action, they own its keys outright.
 *
 * @returns {string | null}
 */
export function matchBinding(spec, scope, surface, bindings, actions) {
  if (!spec) return null;

  for (const action of actions) {
    if (action.scope !== scope && action.scope !== 'global') continue;
    if (!action.surfaces.includes(surface)) continue;

    const bound = bindings.get(action.id);
    if (keySpecEquals(bound, spec)) return action.id;

    if (!action.aliases?.length) continue;
    if (!keySpecEquals(bound, parseKeySpec(action.defaultKey))) continue;
    for (const alias of action.aliases) {
      if (keySpecEquals(parseKeySpec(alias), spec)) return action.id;
    }
  }

  return null;
}
