import { KNOWN_DEPENDENCIES } from '../tuning/dependency-service.js';

export const DEPENDENCY_IDS = new Set(KNOWN_DEPENDENCIES.map(d => d.id));

export function asDependencyId(value) {
  if (typeof value !== 'string' || !DEPENDENCY_IDS.has(value)) return null;
  return value;
}

