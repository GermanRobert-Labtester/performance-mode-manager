// Incremental typed static analysis gate (eslint/node --check; clippy-shaped API).

import { execFile } from '../exec.js';
import path from 'path';
import type { ExecFileTextResult } from '../exec.js';
import { errorRecord, ingestEslintStdout } from './eslint-check.js';

const ALLOW_SUPPRESS_PATTERN = /eslint-disable|@ts-ignore|@ts-expect-error|#\[allow\(/;

type ExecFunction = (command: string, args?: readonly string[], options?: Parameters<typeof execFile>[2]) => Promise<ExecFileTextResult>;
interface AnalysisMessage { readonly severity: string | number; readonly message: string }
interface SuppressionHit {
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly requiresHumanReview: true;
}
interface AnalysisResult {
  file: string;
  ok: boolean;
  errors: number;
  warnings: number;
  messages: AnalysisMessage[];
  suppressions: SuppressionHit[];
}

export class StaticAnalysisGate {
  readonly cwd: string;
  readonly exec: ExecFunction;
  lastClean: { errors: number; warnings: number; files: string[] };
  readonly history: Array<AnalysisResult & { readonly at: number }>;

  constructor({ cwd = process.cwd(), exec = execFile }: { readonly cwd?: string; readonly exec?: ExecFunction } = {}) {
    this.cwd = cwd;
    this.exec = exec;
    this.lastClean = { errors: 0, warnings: 0, files: [] };
    this.history = [];
  }

  /** Detect agent-introduced lint suppressions that need human review. */
  detectSuppressions(sourceText: unknown, filePath: string = 'unknown'): SuppressionHit[] {
    const lines = String(sourceText ?? '').split('\n');
    const hits: SuppressionHit[] = [];
    lines.forEach((line, i) => {
      if (ALLOW_SUPPRESS_PATTERN.test(line)) {
        hits.push({
          file: filePath,
          line: i + 1,
          text: line.trim(),
          requiresHumanReview: true,
        });
      }
    });
    return hits;
  }

  private async runSyntaxCheck(abs: string, result: AnalysisResult): Promise<void> {
    try {
      // Syntax gate — works without eslint binary
      await this.exec(process.execPath, ['--check', abs], {
        timeout: 15000,
        cwd: this.cwd,
      });
    } catch (error: unknown) {
      const details = errorRecord(error);
      result.ok = false;
      result.errors += 1;
      result.messages.push({
        severity: 'error',
        message: typeof details.stderr === 'string'
          ? details.stderr
          : error instanceof Error ? error.message : 'Syntax check failed',
      });
    }
  }

  private async runEslintCheck(abs: string, result: AnalysisResult): Promise<void> {
    try {
      await this.exec('npx', ['eslint', '--format', 'json', abs], {
        timeout: 60000,
        cwd: this.cwd,
        maxBuffer: 8 * 1024 * 1024,
      });
    } catch (error: unknown) {
      const details = errorRecord(error);
      const stdout = typeof details.stdout === 'string' ? details.stdout : '';
      ingestEslintStdout(result, stdout, error);
    }
  }

  async checkFile(filePath: string) {
    const abs = path.isAbsolute(filePath) ? filePath : path.join(this.cwd, filePath);
    const result: AnalysisResult = {
      file: filePath,
      ok: true,
      errors: 0,
      warnings: 0,
      messages: [],
      suppressions: [],
    };

    await this.runSyntaxCheck(abs, result);
    await this.runEslintCheck(abs, result);

    this.history.push({ ...result, at: Date.now() });
    if (result.ok && result.warnings === 0) {
      this.lastClean = {
        errors: 0,
        warnings: 0,
        files: [...new Set([...this.lastClean.files, filePath])],
      };
    }

    return {
      ...result,
      delta: {
        errors: result.errors - (this.lastClean.errors ?? 0),
        warnings: result.warnings - (this.lastClean.warnings ?? 0),
      },
    };
  }

  panelState() {
    const last = this.history[this.history.length - 1];
    return {
      last,
      historyCount: this.history.length,
      lastCleanFiles: this.lastClean.files.length,
      summary: last
        ? `${last.file}: ${last.errors} errors, ${last.warnings} warnings`
        : 'No analysis runs yet',
    };
  }
}

export default StaticAnalysisGate;
