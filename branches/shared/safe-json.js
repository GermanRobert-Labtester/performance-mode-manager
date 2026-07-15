// Safe JSON helpers used at process startup and for persisted state. A corrupt
// file must never take down the app — fall back and optionally log.

import { warn as logWarn } from './log.js';

export function safeJsonParse(text, fallback = null, { label = 'JSON' } = {}) {
  if (text == null || text === '') return fallback;
  if (typeof text !== 'string') return fallback;
  try {
    const parsed = JSON.parse(text);
    return parsed === undefined ? fallback : parsed;
  } catch (error) {
    logWarn(`${label} parse failed:`, error?.message || error);
    return fallback;
  }
}

export function safeJsonParseObject(text, fallback = {}, options = {}) {
  const parsed = safeJsonParse(text, null, options);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
  return parsed;
}

export function readJsonFileSync(readFileSync, filePath, fallback = null, options = {}) {
  try {
    const raw = readFileSync(filePath, 'utf8');
    return safeJsonParse(raw, fallback, { label: options.label || filePath });
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      logWarn(`Could not read ${options.label || filePath}:`, error?.message || error);
    }
    return fallback;
  }
}

export function safeJsonStringify(value, fallback = '{}') {
  try {
    return JSON.stringify(value);
  } catch (error) {
    logWarn('JSON stringify failed:', error?.message || error);
    return fallback;
  }
}
