// Automated typed bug report generator for agent regressions.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from '../exec.js';

const BUG_DIR = path.join(os.homedir(), '.local', 'share', 'codex', 'bugs');

const FIX_CATEGORIES = [
  { pattern: /off.?by.?one|index|length/i, category: 'off-by-one' },
  { pattern: /bounds|range|overflow/i, category: 'missing_bounds_check' },
  { pattern: /undefined|null|cannot read/i, category: 'missing_error_handling' },
  { pattern: /invalid|validation|sanitize/i, category: 'unvalidated_input' },
];

export function suggestFixCategory(errorText: unknown = ''): string {
  const text = String(errorText ?? '');
  for (const row of FIX_CATEGORIES) {
    if (row.pattern.test(text)) return row.category;
  }
  return 'unknown';
}

export async function generateBugReport({
  testName,
  input,
  error,
  stack,
  file,
}: {
  readonly testName?: string;
  readonly input?: unknown;
  readonly error?: unknown;
  readonly stack?: string;
  readonly file?: string;
} = {}) {
  await fs.mkdir(BUG_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(BUG_DIR, `${ts}.md`);
  let blame = '';
  if (file) {
    try {
      const { stdout } = await execFile('git', ['blame', '-L', '1,5', file], { timeout: 5000 });
      blame = stdout;
    } catch { /* ignore */ }
  }
  const errorMessage = error instanceof Error
    ? error.message
    : typeof error === 'object' && error !== null && typeof Reflect.get(error, 'message') === 'string'
      ? String(Reflect.get(error, 'message'))
      : String(error ?? '');
  const errorStack = error instanceof Error ? error.stack : null;
  const category = suggestFixCategory(errorMessage);
  const body = [
    `# Bug Report — ${testName ?? 'regression'}`,
    ``,
    `Generated: ${new Date().toISOString()}`,
    ``,
    `## Failure`,
    `- Test: ${testName ?? 'n/a'}`,
    `- Suggested fix category: **${category}**`,
    ``,
    `## Input`,
    '```json',
    JSON.stringify(input ?? null, null, 2),
    '```',
    ``,
    `## Error`,
    '```',
    errorMessage,
    '```',
    ``,
    `## Stack`,
    '```',
    stack ?? errorStack ?? 'n/a',
    '```',
    blame ? `\n## Git blame (${file})\n\`\`\`\n${blame}\n\`\`\`` : '',
  ].join('\n');
  await fs.writeFile(outPath, body);
  return { path: outPath, category, testName };
}

export default { generateBugReport, suggestFixCategory };
