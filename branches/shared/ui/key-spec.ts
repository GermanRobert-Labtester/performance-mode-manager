// Key-spec parsing and formatting (leaf module for keybindings).

export interface KeySpec {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

const MODIFIERS = new Set(['ctrl', 'shift', 'alt']);
const KEY_PATTERN = /^[A-Za-z0-9?:/.,;'"[\]\\`~!@#$%^&*()\-_=+<>|{}]$/;

function parseModifiers(parts: readonly string[]): Omit<KeySpec, 'key'> | null {
  const flags: Omit<KeySpec, 'key'> = { ctrl: false, shift: false, alt: false };
  for (const part of parts) {
    const name = part.toLowerCase().trim();
    if (!MODIFIERS.has(name)) return null;
    if (name === 'ctrl') {
      if (flags.ctrl) return null;
      flags.ctrl = true;
    } else if (name === 'shift') {
      if (flags.shift) return null;
      flags.shift = true;
    } else if (name === 'alt') {
      if (flags.alt) return null;
      flags.alt = true;
    }
  }
  return flags;
}

export function parseKeySpec(spec: unknown): KeySpec | null {
  if (typeof spec !== 'string' || spec === '') return null;
  const parts = spec.split('+');
  const key = parts.pop();
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return null;
  const flags = parseModifiers(parts);
  if (!flags) return null;
  const modified = flags.ctrl || flags.alt;
  return {
    key: modified ? key.toLowerCase() : key,
    ctrl: flags.ctrl,
    shift: flags.shift,
    alt: flags.alt,
  };
}

export function formatKeySpec(spec: KeySpec | null | undefined): string {
  if (!spec || typeof spec.key !== 'string') return '';
  const parts = [];
  if (spec.ctrl) parts.push('Ctrl');
  if (spec.shift) parts.push('Shift');
  if (spec.alt) parts.push('Alt');
  parts.push(parts.length > 0 ? spec.key.toUpperCase() : spec.key);
  return parts.join('+');
}

export function keySpecEquals(
  a: KeySpec | null | undefined,
  b: KeySpec | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.key === b.key && a.ctrl === b.ctrl && a.shift === b.shift && a.alt === b.alt;
}
