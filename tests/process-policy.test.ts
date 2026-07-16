// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalProcessName,
  isKillableProcessName,
  isProtectedProcessName,
  normalizeKillableProcessName,
} from '../branches/shared/tuning/process-policy.js';

test('process aliases normalize to an allowed application name', () => {
  assert.equal(canonicalProcessName('/usr/bin/google-chrome-stable --profile-directory=Default'), 'chrome');
  assert.equal(normalizeKillableProcessName('libreoffice.bin --writer'), 'libreoffice');
  assert.equal(isKillableProcessName('/opt/Discord/discord'), true);
});

test('shell fragments and unrelated programs are not valid process targets', () => {
  assert.equal(normalizeKillableProcessName('firefox; shutdown now'), null);
  assert.equal(isKillableProcessName('/usr/bin/python worker.py'), false);
  assert.equal(isKillableProcessName('systemd'), false);
});

test('protected desktop and manager processes are recognized', () => {
  assert.equal(isProtectedProcessName('/usr/bin/kwin_wayland'), true);
  assert.equal(isProtectedProcessName('node branches/tui/tui-app.js'), true);
  assert.equal(isProtectedProcessName('tsx branches/tui/tui-app.ts'), true);
  assert.equal(isProtectedProcessName('/usr/bin/firefox'), false);
  // Substring false positive: "node" must not match inside unrelated words as raw includes.
  assert.equal(isProtectedProcessName('/usr/bin/anodenum'), false);
});

test('protected patterns match mixed-case executable names', () => {
  assert.equal(isProtectedProcessName('/usr/sbin/NetworkManager'), true);
  assert.equal(isProtectedProcessName('/usr/bin/Xorg :0'), true);
  assert.equal(isProtectedProcessName('/usr/bin/Xwayland'), true);
  assert.equal(isKillableProcessName('/usr/sbin/NetworkManager'), false);
});

test('normalizeKillableProcessName rejects shell metacharacters', () => {
  assert.equal(normalizeKillableProcessName('firefox;rm -rf /'), null);
  assert.equal(normalizeKillableProcessName('chrome|bash'), null);
  assert.equal(normalizeKillableProcessName('spotify'), 'spotify');
});
