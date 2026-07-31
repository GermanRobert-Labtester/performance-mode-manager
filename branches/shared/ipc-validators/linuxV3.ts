import { asBoundedQuery } from './query-string.js';

export function asLinuxV3Query(value: unknown): string | null {
  return asBoundedQuery(value);
}
