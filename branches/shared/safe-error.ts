// Browser- and Node-safe error sanitizing. Keep this module free of Node
// built-ins because the sandboxed Electron renderer imports it directly.
function property(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

export function sanitizeErrorMessage(error: unknown, maxLength = 240): string {
  const stderr = property(error, 'stderr');
  const message = property(error, 'message');
  const raw =
    (stderr === undefined || stderr === null ? '' : String(stderr).trim()) ||
    (typeof message === 'string' ? message : '') ||
    (typeof error === 'string' ? error : String(error ?? 'Unknown error'));
  return (
    String(raw)
      // eslint-disable-next-line no-control-regex -- intentional control-char strip
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      // Drop absolute home paths and long hex tokens that might leak host detail.
      .replace(/\/home\/[^/\s]+/g, '/home/<user>')
      .replace(/\b[0-9a-f]{32,}\b/gi, '<hex>')
      .trim()
      .slice(0, maxLength) || 'Unknown error'
  );
}
