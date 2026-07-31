// Key specs, user keybinding overrides, and conflict detection.
//
// Validation here is deliberately NON-FATAL. A typo in a hand-edited config must
// never stop the app from starting: every problem produces a warning and falls
// back to the shipped default. The caller decides how to surface the warnings.
//
// Config file: ~/.config/performance-mode-manager/keybindings.json
//   { "monitor.open": "Ctrl+M", "app.quit": "q" }
//
// JSON rather than the originally-specified YAML: this repo keeps runtime
// dependencies to a bare minimum and a YAML parser is not worth adding one.

export type { KeySpec } from './key-spec.js';
export { parseKeySpec, formatKeySpec, keySpecEquals } from './key-spec.js';
export type { ResolvedBindings } from './keybinding-resolve.js';
export { resolveBindings, matchBinding } from './keybinding-resolve.js';
