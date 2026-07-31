/** Validate optional free-text query for Linux V4 snapshot/explain. */
export function asLinuxV4Query(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return null;
  const q = value.trim().slice(0, 200);
  return q.length ? q : null;
}

export default asLinuxV4Query;
