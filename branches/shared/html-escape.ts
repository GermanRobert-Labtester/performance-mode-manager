/**
 * Shared HTML / notification-body escaping for GUI and session export.
 * Keep a single implementation so markup injection fixes apply everywhere.
 */

const ESCAPE_MAP: Readonly<Record<string, string>> = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
  '/': '&#x2F;',
});

/** Escape for HTML text / attribute contexts; strips C0 controls. */
export function escapeHtml(value: unknown): string {
  const text = String(value ?? '')
    // eslint-disable-next-line no-control-regex -- intentional control-char strip
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  return text.replace(/[&<>"'`/]/g, char => ESCAPE_MAP[char] ?? char);
}
