import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'branches/gui/gui-renderer.ts');
const importPattern = /(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function resolveSourceFile(fromFile: string, specifier: string): string {
  const resolved = path.resolve(path.dirname(fromFile), specifier);
  const candidates = path.extname(resolved)
    ? [resolved, resolved.replace(/\.js$/, '.ts'), resolved.replace(/\.cjs$/, '.cts')]
    : [`${resolved}.ts`, `${resolved}.cts`, `${resolved}.js`, `${resolved}.cjs`];
  const sourceFile = candidates.find(candidate => existsSync(candidate));
  assert.ok(sourceFile, `cannot resolve ${specifier} from ${path.relative(root, fromFile)}`);
  return sourceFile;
}

function collectImportGraph(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier) continue;
    assert.ok(
      specifier.startsWith('.') || specifier.startsWith('/'),
      `sandboxed renderer cannot import Node/bare module "${specifier}" from ${path.relative(root, file)}`
    );
    collectImportGraph(resolveSourceFile(file, specifier), seen);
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
    /this\.api\.exportSession/,
    'export.session must call the preload bridge'
  );
  assert.match(
    source,
    /this\.api\.undoLastAction/,
    'undo.last must call the preload bridge'
  );
});
