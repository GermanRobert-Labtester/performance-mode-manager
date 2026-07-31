// Typed incremental eslint gate for agent-touched files.

import { execFile } from '../exec.js';

export async function analyzeFiles(
  paths: readonly string[] = [],
  { cwd, baseline = { errors: 0, warnings: 0 } }: {
    readonly cwd?: string;
    readonly baseline?: { readonly errors: number; readonly warnings: number };
  } = {},
) {
  if (!paths.length) return { clean: true, delta: { errors: 0, warnings: 0 }, results: [] };
  const unique = [...new Set(paths)];
  let stdout = '';
  let stderr = '';
  let code = 0;
  try {
    const out = await execFile('npx', ['eslint', ...unique], { timeout: 60000, cwd });
    stdout = out.stdout ?? '';
  } catch (error: unknown) {
    const details = typeof error === 'object' && error !== null ? Object.fromEntries(Object.entries(error)) : {};
    code = typeof details.code === 'number' ? details.code : 1;
    stdout = typeof details.stdout === 'string' ? details.stdout : '';
    stderr = typeof details.stderr === 'string' ? details.stderr : '';
  }

  const errorCount = (stdout.match(/\berror\b/gi) ?? []).length;
  const warnCount = (stdout.match(/\bwarning\b/gi) ?? []).length;
  const suppressions = (stdout.match(/eslint-disable/g) ?? []).length;

  return {
    clean: code === 0,
    files: unique,
    errorCount,
    warnCount,
    delta: {
      errors: errorCount - baseline.errors,
      warnings: warnCount - baseline.warnings,
    },
    suppressions,
    requiresHumanReview: suppressions > 0,
    output: stdout || stderr,
  };
}

export default { analyzeFiles };
