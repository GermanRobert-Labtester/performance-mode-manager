// Sanitized executable + argv previews before authorization.

import { sanitizeErrorMessage } from '../safe-path.js';
import { planCommandsForFix, type PlannedCommand } from '../optimization-loop/dry-run-planner.js';
import type { OptimizationFix } from '../optimization-loop/contracts.js';

// Include backslash so shell escape/path tricks are sanitized like the original JS.
const SHELL_METACHAR = /[;&|`$<>\\"'!]/;

function sanitizeArg(value: unknown): string {
  if (value == null) return '';
  const str = String(value);
  if (SHELL_METACHAR.test(str)) {
    return str.replace(/[^\w.@=:/+-]/g, '_');
  }
  return str;
}

function parseCommandString(cmd: unknown): { executable: string; args: string[] } {
  const trimmed = String(cmd ?? '').trim();
  if (!trimmed) return { executable: '', args: [] };
  const parts = trimmed.split(/\s+/);
  return { executable: parts[0] ?? '', args: parts.slice(1).map(sanitizeArg) };
}

interface PreviewCommand {
  kind: string;
  executable: string;
  args: string[];
  privileged: boolean;
  display: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function optimizationFix(value: unknown): OptimizationFix | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  const params = isRecord(value.params) ? value.params : undefined;
  return params ? { type: value.type, params } : { type: value.type };
}

/**
 * Build sanitized preview rows for a fix descriptor.
 * @returns {Array<PreviewCommand>}
 */
export function previewCommandsForFix(fix: OptimizationFix | null | undefined): PreviewCommand[] {
  const planned = planCommandsForFix(fix);
  return planned.map((row: PlannedCommand) => {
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
export function previewTransaction(fixes: unknown[] = []): {
  fixCount: number;
  commands: PreviewCommand[];
  privilegedCount: number;
  summary: string;
} {
  const commands: PreviewCommand[] = [];
  for (const fix of fixes) {
    try {
      const candidate = optimizationFix(fix);
      commands.push(...previewCommandsForFix(candidate));
    } catch (error) {
      commands.push({
        kind: 'error',
        executable: '',
        args: [],
        privileged: true,
        display: sanitizeErrorMessage(error as Error),
      });
    }
  }
  return {
    fixCount: fixes.length,
    commands,
    privilegedCount: commands.filter((c) => c.privileged).length,
    summary: `${fixes.length} change(s), ${commands.length} command(s)`,
  };
}

export default { previewCommandsForFix, previewTransaction };
