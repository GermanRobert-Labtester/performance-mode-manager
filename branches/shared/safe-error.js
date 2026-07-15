// Browser- and Node-safe error sanitizing. Keep this module free of Node
// built-ins because the sandboxed Electron renderer imports it directly.
export function sanitizeErrorMessage(error, maxLength = 240) {
  const raw = error?.stderr?.toString?.()?.trim?.()
    || error?.message
    || (typeof error === 'string' ? error : String(error ?? 'Unknown error'));
  return String(raw)
    // eslint-disable-next-line no-control-regex -- intentional control-char strip
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    // Drop absolute home paths and long hex tokens that might leak host detail.
    .replace(/\/home\/[^/\s]+/g, '/home/<user>')
    .replace(/\b[0-9a-f]{32,}\b/gi, '<hex>')
    .trim()
    .slice(0, maxLength) || 'Unknown error';
}
