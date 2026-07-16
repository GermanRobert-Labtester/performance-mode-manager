const OOM_LEVELS = new Set(['soft', 'hard', 'immune']);

export function asOomProtectionLevel(value) {
  const level = String(value ?? '').trim();
  return OOM_LEVELS.has(level) ? level : null;
}

export function asOomScoreAdj(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= -1000 && n <= 1000 ? n : null;
}

export function asRestoreconPath(value) {
  const path = String(value ?? '').trim();
  if (!path.startsWith('/') || path.length > 256 || path.includes('\0')) return null;
  return path;
}

export function asSelinuxBoolean(value) {
  const name = String(value ?? '').trim();
  return /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name) ? name : null;
}

export function asMinFreeKbytes(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 1024 && n <= 10_485_760 ? n : null;
}