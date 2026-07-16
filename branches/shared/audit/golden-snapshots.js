// Golden snapshot test helpers — freeze expected structures for agent regressions.

import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';

/**
 * Deep-sort object keys for stable JSON snapshots.
 */
export function stableStringify(value, space = 2) {
  return JSON.stringify(sortKeys(value), null, space);
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys(value[key]);
    }
    return out;
  }
  return value;
}

/**
 * Compare actual against expected golden. When UPDATE_GOLDEN=1, rewrite file.
 */
export async function assertGolden(actual, goldenPath, { update = process.env.UPDATE_GOLDEN === '1' } = {}) {
  const serialised = stableStringify(actual);
  if (update) {
    await fs.mkdir(path.dirname(goldenPath), { recursive: true });
    await fs.writeFile(goldenPath, `${serialised}\n`);
    return { updated: true, path: goldenPath };
  }
  let expected;
  try {
    expected = await fs.readFile(goldenPath, 'utf8');
  } catch {
    // First run: write golden so developers can commit it
    await fs.mkdir(path.dirname(goldenPath), { recursive: true });
    await fs.writeFile(goldenPath, `${serialised}\n`);
    return { created: true, path: goldenPath };
  }
  assert.equal(serialised.trim(), expected.trim(), `Golden mismatch: ${goldenPath}`);
  return { matched: true, path: goldenPath };
}

export function stripVolatile(snapshot, keys = ['capturedAt', 'id', 'timestamp', 'recordedAt']) {
  if (Array.isArray(snapshot)) return snapshot.map(s => stripVolatile(s, keys));
  if (snapshot && typeof snapshot === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(snapshot)) {
      if (keys.includes(k)) continue;
      out[k] = stripVolatile(v, keys);
    }
    return out;
  }
  return snapshot;
}

export default { assertGolden, stableStringify, stripVolatile };
