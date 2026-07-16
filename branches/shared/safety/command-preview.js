// Sanitized executable + argv previews before authorization.

import { sanitizeErrorMessage } from '../safe-path.js';
import { planCommandsForFix } from '../optimization-loop/dry-run-planner.js';

const SHELL_METACHAR = /[;&|`$<>\\"'!]/;

function sanitizeArg(value) {
  if (value == null) return '';
  const str = String(value);
  if (SHELL_METACHAR.test(str)) {
    return str.replace(/[^\w.@=:/+-]/g, '_');
  }
  return str;
}

function parseCommandString(cmd) {
  const trimmed = String(cmd ?? '').trim();
  if (!trimmed) return { executable: '', args: [] };
  const parts = trimmed.split(/\s+/);
  return { executable: parts[0] ?? '', args: parts.slice(1).map(sanitizeArg) };
}

/**
 * Build sanitized preview rows for a fix descriptor.
 * @returns {Array<{ executable: string, args: string[], privileged: boolean, kind: string, display: string }>}
 */
export function previewCommandsForFix(fix) {
  const planned = planCommandsForFix(fix);
  return planned.map(row => {
    if (row.kind === 'profile') {
      const key = fix?.params?.profileKey ?? 'unknown';
      return {
        kind: row.kind,
        executable: 'performance-mode-manager',
        args: ['applyProfile', sanitizeArg(key)],
        privileged: Boolean(row.privileged),
        display: `applyProfile(${key})`,
      };
    }
    const parsed = parseCommandString(row.command);
    return {
      kind: row.kind,
      executable: parsed.executable,
      args: parsed.args,
      privileged: Boolean(row.privileged),
      display: [parsed.executable, ...parsed.args].filter(Boolean).join(' '),
    };
  });
}

/**
 * @param {object[]} fixes
 */
export function previewTransaction(fixes = []) {
  const commands = [];
  for (const fix of fixes) {
    try {
      commands.push(...previewCommandsForFix(fix));
    } catch (error) {
      commands.push({
        kind: 'error',
        executable: '',
        args: [],
        privileged: true,
        display: sanitizeErrorMessage(error),
      });
    }
  }
  return {
    fixCount: fixes.length,
    commands,
    privilegedCount: commands.filter(c => c.privileged).length,
    summary: `${fixes.length} change(s), ${commands.length} command(s)`,
  };
}

export default { previewCommandsForFix, previewTransaction };