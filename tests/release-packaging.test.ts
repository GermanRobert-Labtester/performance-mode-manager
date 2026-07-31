// Guards the release artefacts that no other suite reads: the electron-builder
// manifest, the desktop entry, and the launcher the desktop entry executes.
//
// These files are only exercised on a real install, so a mistake here survives
// a fully green `npm test` and only shows up on a user's machine.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const packageJson = JSON.parse(read('package.json')) as {
  build: { files: string[]; linux: { icon: string } };
};
const desktopEntry = read('performance-mode-manager.desktop');
const installScript = read('INSTALL.sh');
const launcher = read('bin/performance-mode-manager');

function desktopValue(key: string): string | null {
  const match = new RegExp(String.raw`^${key}=(.*)$`, 'm').exec(desktopEntry);
  return match ? match[1].trim() : null;
}

test('the packaged app ships no source maps', () => {
  // `files` is a whitelist of globs, and "build/**/*" sweeps in every .js.map
  // tsc emits — 6.7 MB against 3.2 MB of actual JS, more than doubling the
  // payload. The emitted JS is unminified, so stack traces stay readable
  // without them.
  const excludesMaps = packageJson.build.files.some(glob => /^!.*\.map$/.test(glob));
  assert.ok(excludesMaps, 'build.files should negate *.map so source maps stay out of the RPM');
});

test('the desktop entry points at an icon the installer actually installs', () => {
  const icon = desktopValue('Icon');
  assert.ok(icon, 'the desktop entry needs an Icon key');
  // A bare name is resolved against the icon theme, so the installer has to put
  // a matching file there. Shipping a name nothing installs yields a blank
  // launcher tile, which is worse than a generic stock icon.
  //
  // Checked as two facts rather than one literal path, because the installer
  // builds the destination from a variable: a theme directory has to exist, and
  // something has to land in it under the exact name the entry asks for.
  assert.match(
    installScript,
    /icons\/hicolor\/\d+x\d+\/apps/,
    'INSTALL.sh should target a hicolor theme directory',
  );
  assert.match(
    installScript,
    new RegExp(String.raw`/${icon}\.png"`),
    `INSTALL.sh should install the icon as ${icon}.png`,
  );
});

test('the installed icon comes from the icon the build already ships', () => {
  // assets/icon.png is the same file electron-builder uses for the RPM, so the
  // two install paths cannot drift into different artwork.
  assert.match(installScript, /assets\/icon\.png/, 'INSTALL.sh should install the bundled assets/icon.png');
});

test('the launcher reports a failed start instead of exiting silently', () => {
  // The desktop entry runs with Terminal=false, so stderr goes to the journal
  // and the user sees nothing at all. `npm start` compiles before launching,
  // which means any TypeScript error turns a double-click into a no-op.
  assert.match(
    launcher,
    /notify-send|zenity|kdialog/,
    'bin/performance-mode-manager should surface a launch failure to the desktop',
  );
});

test('the desktop entry launches the installed command', () => {
  assert.equal(desktopValue('Exec'), 'performance-mode-manager');
  assert.equal(desktopValue('Terminal'), 'false');
});
