import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'branches/gui/gui-renderer.js');
const importPattern = /(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function collectImportGraph(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1];
    assert.ok(
      specifier.startsWith('.') || specifier.startsWith('/'),
      `sandboxed renderer cannot import Node/bare module "${specifier}" from ${path.relative(root, file)}`
    );
    const resolved = path.resolve(path.dirname(file), specifier);
    collectImportGraph(path.extname(resolved) ? resolved : `${resolved}.js`, seen);
  }
  return seen;
}

test('sandboxed GUI renderer import graph contains no Node built-ins', () => {
  const graph = collectImportGraph(entry);
  assert.ok(graph.size >= 10, 'expected to inspect the full renderer module graph');
});
