// Service tuning results are unions whose failure members disagree about
// carrying `error` or `stderr`, and the TUI project compiles without
// strictNullChecks — where `if (result.success)` cannot narrow the failure
// branch away. Probing the object covers both shapes without a cast.

export function resultField(result: unknown, key: string): unknown {
  return typeof result === 'object' && result !== null ? Reflect.get(result, key) : undefined;
}

export function failureText(result: unknown, fallback: string): string {
  const error = resultField(result, 'error');
  if (typeof error === 'string' && error) return error;
  const stderr = resultField(result, 'stderr');
  if (typeof stderr === 'string' && stderr) return stderr;
  return fallback;
}

export default { resultField, failureText };
