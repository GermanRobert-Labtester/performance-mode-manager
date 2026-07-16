// Incremental static analysis gate (eslint/node --check style for JS; clippy-shaped API).

import { execFile } from '../exec.js';
import path from 'path';

const ALLOW_SUPPRESS_PATTERN = /eslint-disable|@ts-ignore|@ts-expect-error|#\[allow\(/;

export class StaticAnalysisGate {
  constructor({ cwd = process.cwd(), exec = execFile } = {}) {
    this.cwd = cwd;
    this.exec = exec;
    this.lastClean = { errors: 0, warnings: 0, files: [] };
    this.history = [];
  }

  /** Detect agent-introduced lint suppressions that need human review. */
  detectSuppressions(sourceText, filePath = 'unknown') {
    const lines = String(sourceText ?? '').split('\n');
    const hits = [];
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

  async checkFile(filePath) {
    const abs = path.isAbsolute(filePath) ? filePath : path.join(this.cwd, filePath);
    const result = {
      file: filePath,
      ok: true,
      errors: 0,
      warnings: 0,
      messages: [],
      suppressions: [],
    };

    try {
      // Syntax gate — works without eslint binary
      await this.exec(process.execPath, ['--check', abs], {
        timeout: 15000,
        cwd: this.cwd,
      });
    } catch (error) {
      result.ok = false;
      result.errors += 1;
      result.messages.push({
        severity: 'error',
        message: error?.stderr || error?.message || 'Syntax check failed',
      });
    }

    try {
      await this.exec('npx', ['eslint', '--format', 'json', abs], {
        timeout: 60000,
        cwd: this.cwd,
        maxBuffer: 8 * 1024 * 1024,
      });
    } catch (error) {
      const stdout = error?.stdout ?? '';
      try {
        const parsed = JSON.parse(stdout);
        for (const file of parsed) {
          for (const msg of file.messages ?? []) {
            result.messages.push(msg);
            if (msg.severity === 2) {
              result.errors += 1;
              result.ok = false;
            } else if (msg.severity === 1) {
              result.warnings += 1;
            }
          }
        }
      } catch {
        if (error?.code !== 0 && error?.message) {
          // eslint not installed or parse failure — soft warn only
          result.messages.push({ severity: 'info', message: 'eslint unavailable or non-JSON output' });
        }
      }
    }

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
