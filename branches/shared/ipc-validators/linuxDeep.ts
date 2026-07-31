import { asBoundedQuery } from './query-string.js';

export function asLinuxDeepQuery(value: unknown): string | null {
  return asBoundedQuery(value);
}
