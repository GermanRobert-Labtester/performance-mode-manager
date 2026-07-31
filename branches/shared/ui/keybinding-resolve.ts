// Binding merge, conflict detection, and match for keybindings.

import type { ActionDefinition, ActionScope, ActionSurface } from './action-registry.js';
import {
  formatKeySpec,
  keySpecEquals,
  parseKeySpec,
  type KeySpec,
} from './key-spec.js';

export interface ResolvedBindings {
  bindings: Map<string, KeySpec>;
  warnings: string[];
}

function actionsCompete(a: ActionDefinition, b: ActionDefinition): boolean {
  const scopesOverlap = a.scope === b.scope || a.scope === 'global' || b.scope === 'global';
  if (!scopesOverlap) return false;
  return a.surfaces.some(surface => b.surfaces.includes(surface));
}

function findConflict(
  action: ActionDefinition,
  spec: KeySpec,
  bindings: ReadonlyMap<string, KeySpec>,
  actionsById: ReadonlyMap<string, ActionDefinition>,
): string | null {
  for (const [otherId, otherSpec] of bindings) {
    if (otherId === action.id) continue;
    if (!keySpecEquals(otherSpec, spec)) continue;
    const other = actionsById.get(otherId);
    if (other && actionsCompete(action, other)) return otherId;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collectOverrides(
  userConfig: Record<string, unknown>,
  actionsById: ReadonlyMap<string, ActionDefinition>,
  warnings: string[],
): { action: ActionDefinition; spec: KeySpec }[] {
  const overrides: { action: ActionDefinition; spec: KeySpec }[] = [];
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
  return overrides;
}

function applyOverride(
  action: ActionDefinition,
  spec: KeySpec,
  bindings: Map<string, KeySpec>,
  actionsById: ReadonlyMap<string, ActionDefinition>,
  warnings: string[],
): void {
  const conflictId = findConflict(action, spec, bindings, actionsById);
  if (!conflictId) {
    bindings.set(action.id, spec);
    return;
  }
  warnings.push(
    `Keybinding conflict: "${formatKeySpec(spec)}" is already bound to "${conflictId}"; `
    + `"${action.id}" falls back to its default.`,
  );
  const fallback = parseKeySpec(action.defaultKey);
  if (fallback && !findConflict(action, fallback, bindings, actionsById)) {
    bindings.set(action.id, fallback);
  }
}

export function resolveBindings(
  userConfig: unknown,
  actions: readonly ActionDefinition[],
): ResolvedBindings {
  const warnings: string[] = [];
  const bindings = new Map<string, KeySpec>();
  const actionsById = new Map(actions.map(action => [action.id, action]));

  for (const action of actions) {
    const spec = parseKeySpec(action.defaultKey);
    if (spec) bindings.set(action.id, spec);
  }

  if (!isRecord(userConfig)) return { bindings, warnings };

  const overrides = collectOverrides(userConfig, actionsById, warnings);
  for (const { action } of overrides) bindings.delete(action.id);
  for (const { action, spec } of overrides) {
    applyOverride(action, spec, bindings, actionsById, warnings);
  }

  return { bindings, warnings };
}

function actionMatchesSpec(
  action: ActionDefinition,
  spec: KeySpec,
  bindings: ReadonlyMap<string, KeySpec>,
): boolean {
  const bound = bindings.get(action.id);
  if (keySpecEquals(bound, spec)) return true;
  if (!action.aliases?.length) return false;
  if (!keySpecEquals(bound, parseKeySpec(action.defaultKey))) return false;
  return action.aliases.some(alias => keySpecEquals(parseKeySpec(alias), spec));
}

export function matchBinding(
  spec: KeySpec | null | undefined,
  scope: ActionScope,
  surface: ActionSurface,
  bindings: ReadonlyMap<string, KeySpec>,
  actions: readonly ActionDefinition[],
): string | null {
  if (!spec) return null;
  for (const action of actions) {
    if (action.scope !== scope && action.scope !== 'global') continue;
    if (!action.surfaces.includes(surface)) continue;
    if (actionMatchesSpec(action, spec, bindings)) return action.id;
  }
  return null;
}
