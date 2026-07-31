import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = fileURLToPath(new URL('../', import.meta.url));
const BUILD_ROOT = path.join(REPOSITORY_ROOT, 'build');
const BUILD_INFO_FILE = path.join(REPOSITORY_ROOT, '.cache', 'typescript', 'gui-build.tsbuildinfo');

const STATIC_FILES = [
  'branches/gui/enhanced-index.html',
  'branches/gui/gui-monitor.css',
  'branches/gui/gui-themes.css',
  'branches/gui/gui-timeline.css',
  'branches/gui/locales/ar.json',
  'branches/gui/locales/en.json',
  'assets/icon.png',
  // Two runtime update/version probes resolve ../../../package.json from
  // emitted modules. Mirroring the manifest at build/package.json preserves
  // that existing module-relative contract in both source and emitted trees.
  'package.json',
] as const;

function assertBuildRoot(): void {
  if (path.dirname(BUILD_ROOT) !== path.resolve(REPOSITORY_ROOT) || path.basename(BUILD_ROOT) !== 'build') {
    throw new Error(`Refusing unsafe build output path: ${BUILD_ROOT}`);
  }
}

async function copyStaticFiles(): Promise<void> {
  for (const relativePath of STATIC_FILES) {
    const source = path.join(REPOSITORY_ROOT, relativePath);
    const destination = path.join(BUILD_ROOT, relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}

async function main(): Promise<void> {
  assertBuildRoot();
  const operation = process.argv[2];
  if (operation === 'clean') {
    await Promise.all([
      rm(BUILD_ROOT, { recursive: true, force: true }),
      rm(BUILD_INFO_FILE, { force: true }),
    ]);
    return;
  }
  if (operation === 'copy') {
    await copyStaticFiles();
    return;
  }
  throw new Error('Usage: tsx scripts/gui-build-files.ts <clean|copy>');
}

await main();
