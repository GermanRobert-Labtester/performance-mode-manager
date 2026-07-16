// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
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

test('sandboxed GUI renderer does not dynamically import main-process QOL modules', () => {
  const source = readFileSync(entry, 'utf8');
  assert.doesNotMatch(
    source,
    /import\s*\(\s*['"][^'"]*shared\/qol\//,
    'session export and undo must cross via IPC, not dynamic import'
  );
  assert.match(
    source,
    /window\.api\.exportSession/,
    'export.session must call the preload bridge'
  );
  assert.match(
    source,
    /window\.api\.undoLastAction/,
    'undo.last must call the preload bridge'
  );
});
