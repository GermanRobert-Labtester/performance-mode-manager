// Incremental eslint gate for agent-touched files.

import { execFile } from '../exec.js';

export async function analyzeFiles(paths = [], { cwd, baseline = { errors: 0, warnings: 0 } } = {}) {
  if (!paths.length) return { clean: true, delta: { errors: 0, warnings: 0 }, results: [] };
  const unique = [...new Set(paths)];
  let stdout = '';
  let stderr = '';
  let code = 0;
  try {
    const out = await execFile('npx', ['eslint', ...unique], { timeout: 60000, cwd });
    stdout = out.stdout ?? '';
  } catch (error) {
    code = error.code ?? 1;
    stdout = error.stdout ?? '';
    stderr = error.stderr ?? '';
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