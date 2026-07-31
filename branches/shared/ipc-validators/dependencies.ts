import { KNOWN_DEPENDENCIES } from '../tuning/dependency-service.js';

export const DEPENDENCY_IDS = new Set(
  KNOWN_DEPENDENCIES.map((dependency: { id: string }) => dependency.id),
);

export function asDependencyId(value: unknown): string | null {
  if (typeof value !== 'string' || !DEPENDENCY_IDS.has(value)) return null;
  return value;
}
