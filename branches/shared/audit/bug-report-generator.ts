// Automated typed bug report generator for agent-introduced regressions.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFile } from '../exec.js';

const DEFAULT_BUG_DIR = path.join(os.homedir(), '.local', 'share', 'codex', 'bugs');

export const FIX_CATEGORIES = Object.freeze([
  'off-by-one',
  'missing_bounds_check',
  'missing_error_handling',
  'unvalidated_input',
  'privilege_bypass',
  'state_corruption',
  'race_condition',
  'unknown',
 ] as const);

export type FixCategory = typeof FIX_CATEGORIES[number];
export interface BugFailure {
  readonly message?: string;
  readonly error?: string;
  readonly name?: string;
  readonly testName?: string;
  readonly counterexample?: unknown;
  readonly input?: unknown;
  readonly minimised?: unknown;
  readonly stack?: string;
  readonly severity?: string;
  readonly file?: string;
  readonly line?: number;
}
interface GitBlame { readonly author?: string; readonly summary?: string; readonly commit?: string }
export interface BugReport {
  readonly id: string;
  readonly generatedAt: string;
  readonly title: string;
  readonly testName: string;
  readonly message: string;
  readonly stack: string | null;
  readonly input: unknown;
  readonly minimisedInput: unknown;
  readonly fixCategory: FixCategory;
  readonly severity: string;
  readonly blame: GitBlame | null;
  readonly suggestion: string;
  readonly file: string | null;
  readonly line: number | null;
}

const CATEGORY_PATTERNS: ReadonlyArray<readonly [FixCategory, RegExp]> = [
  ['off-by-one', /off.?by.?one|index|length\s*-\s*1/],
  ['missing_bounds_check', /range|bounds|out of range|einval|swappiness/],
  ['missing_error_handling', /catch|unhandled|throw|error handling/],
  ['unvalidated_input', /invalid|validate|sanitize|schema/],
  ['privilege_bypass', /eperm|privilege|pkexec|sudo/],
  ['state_corruption', /corrupt|snapshot|invariant|state/],
  ['race_condition', /race|concurrent|timeout|flaky/],
];

export function classifyFixCategory(failure: BugFailure = {}): FixCategory {
  const text = [
    failure.message,
    failure.error,
    failure.name,
    JSON.stringify(failure.counterexample ?? ''),
  ].join(' ').toLowerCase();

  const hit = CATEGORY_PATTERNS.find(([, pattern]) => pattern.test(text));
  return hit?.[0] ?? 'unknown';
}

async function gitBlame(file: string | undefined, line: number | undefined): Promise<GitBlame | null> {
  if (!file || !line) return null;
  try {
    const { stdout } = await execFile(
      'git',
      ['blame', '-L', `${line},${line}`, '--porcelain', file],
      { timeout: 5000 }
    );
    const author = /^author (.+)$/m.exec(stdout)?.[1];
    const summary = /^summary (.+)$/m.exec(stdout)?.[1];
    const commit = stdout.split('\n')[0]?.split(' ')[0];
    return { author, summary, commit };
  } catch {
    return null;
  }
}

export function renderBugReportMarkdown(report: BugReport): string {
  return [
    `# Bug Report: ${report.title}`,
    '',
    `- **Generated:** ${report.generatedAt}`,
    `- **Test:** \`${report.testName}\``,
    `- **Category:** ${report.fixCategory}`,
    `- **Severity:** ${report.severity}`,
    '',
    '## Failure',
    '```',
    report.message,
    '```',
    '',
    '## Minimised input',
    '```json',
    JSON.stringify(report.minimisedInput ?? report.input, null, 2),
    '```',
    '',
    report.stack ? `## Stack\n\`\`\`\n${report.stack}\n\`\`\`\n` : '',
    report.blame ? `## Git blame\n- Author: ${report.blame.author}\n- Commit: ${report.blame.commit}\n- ${report.blame.summary}\n` : '',
    '## Suggested next step',
    report.suggestion,
    '',
  ].filter(Boolean).join('\n');
}

export async function generateBugReport(failure: BugFailure, {
  bugDir = DEFAULT_BUG_DIR,
  write = true,
}: { readonly bugDir?: string; readonly write?: boolean } = {}) {
  const fixCategory = classifyFixCategory(failure);
  const blame = await gitBlame(failure.file, failure.line);
  const report: BugReport = {
    id: `${Date.now()}`,
    generatedAt: new Date().toISOString(),
    title: failure.name ?? failure.testName ?? 'Unnamed failure',
    testName: failure.testName ?? failure.name ?? 'unknown',
    message: failure.message ?? failure.error ?? 'Test failed',
    stack: failure.stack ?? null,
    input: failure.counterexample ?? failure.input ?? null,
    minimisedInput: failure.minimised ?? failure.counterexample ?? null,
    fixCategory,
    severity: failure.severity ?? (fixCategory === 'privilege_bypass' ? 'CRITICAL' : 'HIGH'),
    blame,
    suggestion: suggestionFor(fixCategory),
    file: failure.file ?? null,
    line: failure.line ?? null,
  };

  const markdown = renderBugReportMarkdown(report);
  let pathWritten = null;
  if (write) {
    await fs.mkdir(bugDir, { recursive: true });
    pathWritten = path.join(bugDir, `${report.id}.md`);
    await fs.writeFile(pathWritten, markdown);
  }

  return { report, markdown, path: pathWritten, categories: FIX_CATEGORIES };
}

const SUGGESTIONS: Readonly<Record<FixCategory, string>> = {
  'off-by-one': 'Check loop bounds and array indexing at the blamed line.',
  missing_bounds_check: 'Validate input against documented safe ranges before applying.',
  missing_error_handling: 'Propagate errors instead of swallowing; add a failure path test.',
  unvalidated_input: 'Route the value through ipc-validate / schema validators.',
  privilege_bypass: 'Ensure pkexec path and privilege audit trail fire for this action.',
  state_corruption: 'Capture pre-action snapshot and verify postconditions.',
  race_condition: 'Add locking or serialise the action pipeline for this resource.',
  unknown: 'Reproduce with the minimised input and inspect the stack trace.',
};

function suggestionFor(category: FixCategory): string {
  return SUGGESTIONS[category] ?? SUGGESTIONS.unknown;
}

export default { generateBugReport, classifyFixCategory, renderBugReportMarkdown, FIX_CATEGORIES };
