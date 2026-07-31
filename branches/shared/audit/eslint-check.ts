// ESLint JSON output parsing for the static analysis gate.

function errorRecord(error: unknown): Record<string, unknown> {
  return typeof error === 'object' && error !== null ? Object.fromEntries(Object.entries(error)) : {};
}

export interface EslintAnalysisResult {
  ok: boolean;
  errors: number;
  warnings: number;
  messages: Array<{ severity: string | number; message: string }>;
}

export function applyEslintMessage(result: EslintAnalysisResult, rawMessage: unknown): void {
  const messageRecord = errorRecord(rawMessage);
  const severity = typeof messageRecord.severity === 'number' ? messageRecord.severity : 0;
  result.messages.push({
    severity,
    message: typeof messageRecord.message === 'string' ? messageRecord.message : 'Unknown lint diagnostic',
  });
  if (severity === 2) {
    result.errors += 1;
    result.ok = false;
  } else if (severity === 1) {
    result.warnings += 1;
  }
}

export function ingestEslintStdout(result: EslintAnalysisResult, stdout: string, error: unknown): void {
  const details = errorRecord(error);
  try {
    const parsed: unknown = JSON.parse(stdout);
    for (const file of Array.isArray(parsed) ? parsed : []) {
      const fileRecord = errorRecord(file);
      for (const rawMessage of Array.isArray(fileRecord.messages) ? fileRecord.messages : []) {
        applyEslintMessage(result, rawMessage);
      }
    }
  } catch {
    if (details.code !== 0 && error instanceof Error) {
      result.messages.push({ severity: 'info', message: 'eslint unavailable or non-JSON output' });
    }
  }
}

export { errorRecord };
