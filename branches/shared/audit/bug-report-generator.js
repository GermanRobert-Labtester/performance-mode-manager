// Automated bug report generator for agent-introduced regressions.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFile } from '../exec.js';

const DEFAULT_BUG_DIR = path.join(os.homedir(), '.local', 'share', 'codex', 'bugs');

const FIX_CATEGORIES = Object.freeze([
  'off-by-one',
  'missing_bounds_check',
  'missing_error_handling',
  'unvalidated_input',
  'privilege_bypass',
  'state_corruption',
  'race_condition',
  'unknown',
]);

export function classifyFixCategory(failure = {}) {
  const text = [
    failure.message,
    failure.error,
    failure.name,
    JSON.stringify(failure.counterexample ?? ''),
  ].join(' ').toLowerCase();

  if (/off.?by.?one|index|length\s*-\s*1/.test(text)) return 'off-by-one';
  if (/range|bounds|out of range|einval|swappiness/.test(text)) return 'missing_bounds_check';
  if (/catch|unhandled|throw|error handling/.test(text)) return 'missing_error_handling';
  if (/invalid|validate|sanitize|schema/.test(text)) return 'unvalidated_input';
  if (/eperm|privilege|pkexec|sudo/.test(text)) return 'privilege_bypass';
  if (/corrupt|snapshot|invariant|state/.test(text)) return 'state_corruption';
  if (/race|concurrent|timeout|flaky/.test(text)) return 'race_condition';
  return 'unknown';
}

async function gitBlame(file, line) {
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

export function renderBugReportMarkdown(report) {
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

export async function generateBugReport(failure, {
  bugDir = DEFAULT_BUG_DIR,
  write = true,
} = {}) {
  const fixCategory = classifyFixCategory(failure);
  const blame = await gitBlame(failure.file, failure.line);
  const report = {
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

function suggestionFor(category) {
  switch (category) {
    case 'off-by-one': return 'Check loop bounds and array indexing at the blamed line.';
    case 'missing_bounds_check': return 'Validate input against documented safe ranges before applying.';
    case 'missing_error_handling': return 'Propagate errors instead of swallowing; add a failure path test.';
    case 'unvalidated_input': return 'Route the value through ipc-validate / schema validators.';
    case 'privilege_bypass': return 'Ensure pkexec path and privilege audit trail fire for this action.';
    case 'state_corruption': return 'Capture pre-action snapshot and verify postconditions.';
    case 'race_condition': return 'Add locking or serialise the action pipeline for this resource.';
    default: return 'Reproduce with the minimised input and inspect the stack trace.';
  }
}

export default { generateBugReport, classifyFixCategory, renderBugReportMarkdown, FIX_CATEGORIES };
