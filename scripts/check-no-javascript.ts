import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SOURCE_ROOTS = ['branches', 'tests', 'scripts', 'types'] as const;
const JAVASCRIPT_EXTENSION = /\.(?:cjs|mjs|js|jsx)$/i;

async function collectJavaScript(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...await collectJavaScript(absolute));
    } else if (entry.isFile() && JAVASCRIPT_EXTENSION.test(entry.name)) {
      found.push(path.relative(REPOSITORY_ROOT, absolute));
    }
  }
  return found;
}

async function collectTopLevelJavaScript(): Promise<string[]> {
  return (await readdir(REPOSITORY_ROOT, { withFileTypes: true }))
    .filter(entry => entry.isFile() && JAVASCRIPT_EXTENSION.test(entry.name))
    .map(entry => entry.name);
}

const discovered = (await Promise.all([
  collectTopLevelJavaScript(),
  ...SOURCE_ROOTS.map(root => collectJavaScript(path.join(REPOSITORY_ROOT, root))),
])).flat().sort();

if (discovered.length > 0) {
  console.error('Undocumented first-party JavaScript source is not allowed:');
  for (const file of discovered) console.error(`- ${file}`);
  process.exitCode = 1;
} else {
  console.log('No first-party JavaScript-family source files found.');
}
