// Typed golden snapshot testing for rendered outputs.

import crypto from 'crypto';

export function normalizeForSnapshot(text: unknown): string {
  return String(text ?? '')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, '<ISO>')
    .replace(/\d{10,}/g, '<TS>')
    .trim();
}

export function hashSnapshot(text: unknown): string {
  return crypto.createHash('sha256').update(normalizeForSnapshot(text)).digest('hex').slice(0, 16);
}

export function compareGolden(actual: unknown, expected: unknown) {
  const a = normalizeForSnapshot(actual);
  const e = normalizeForSnapshot(expected);
  if (a === e) return { match: true, diff: null };
  const linesA = a.split('\n');
  const linesE = e.split('\n');
  const diff: Array<{ line: number; expected: string | undefined; actual: string | undefined }> = [];
  const max = Math.max(linesA.length, linesE.length);
  for (let i = 0; i < max; i += 1) {
    if (linesA[i] !== linesE[i]) diff.push({ line: i + 1, expected: linesE[i], actual: linesA[i] });
  }
  return { match: false, diff };
}

export const GOLDEN_FIXTURES = Object.freeze({
  'boot-blame-table': `UNIT                  TIME\nmulti-user.target     1.2s\n`,
  'psi-dashboard': `CPU some avg10=0.5\nMEM some avg10=0.2\n`,
});

export default { compareGolden, hashSnapshot, GOLDEN_FIXTURES };
