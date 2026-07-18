// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_ELECTRON_PERMISSIONS,
  DENIED_ELECTRON_PERMISSIONS,
  DISABLED_BLINK_FEATURES,
  PERMISSIONS_POLICY,
  buildContentSecurityPolicy,
  buildSecurityResponseHeaders,
  shouldDenyPermission
} from '../branches/gui/security-policy.js';

test('shouldDenyPermission blocks privileged Web APIs', () => {
  for (const permission of ['bluetooth', 'usb', 'serial', 'hid', 'nfc', 'unknown']) {
    assert.equal(shouldDenyPermission(permission), true, `expected ${permission} to be denied`);
  }
});

test('shouldDenyPermission denies by default, including permissions newer than the deny list', () => {
  for (const permission of ['idle-detection', 'keyboardLock', 'speaker-selection', 'storage-access', 'some-future-permission', '', null, undefined]) {
    assert.equal(shouldDenyPermission(permission), true, `expected ${String(permission)} to be denied`);
  }
});

test('clipboard write is allowed for the Copy buttons while clipboard read stays denied', () => {
  assert.equal(shouldDenyPermission('clipboard-sanitized-write'), false);
  assert.equal(shouldDenyPermission('clipboard-read'), true);
});

test('allow and deny lists never overlap', () => {
  for (const permission of ALLOWED_ELECTRON_PERMISSIONS) {
    assert.ok(!DENIED_ELECTRON_PERMISSIONS.has(permission),
      `${permission} is both allowed and denied; the deny list wins and would break the feature relying on it`);
  }
});

test('DISABLED_BLINK_FEATURES covers scanner-flagged privileged APIs', () => {
  for (const feature of ['WebBluetooth', 'WebUSB', 'WebSerial', 'WebHID', 'WebNFC', 'WebGPU']) {
    assert.match(DISABLED_BLINK_FEATURES, new RegExp(feature));
  }
});

test('PERMISSIONS_POLICY disables bluetooth, usb, serial, and hid', () => {
  assert.match(PERMISSIONS_POLICY, /bluetooth=\(\)/);
  assert.match(PERMISSIONS_POLICY, /usb=\(\)/);
  assert.match(PERMISSIONS_POLICY, /serial=\(\)/);
  assert.match(PERMISSIONS_POLICY, /hid=\(\)/);
});

test('buildSecurityResponseHeaders includes hardened Permissions-Policy', () => {
  const headers = buildSecurityResponseHeaders();
  assert.equal(headers['Permissions-Policy'][0], PERMISSIONS_POLICY);
  assert.ok(headers['Content-Security-Policy'][0].includes("default-src 'self'"));
});

test('DENIED_ELECTRON_PERMISSIONS stays in sync with policy surface', () => {
  for (const permission of ['bluetooth', 'usb', 'serial', 'hid']) {
    assert.ok(DENIED_ELECTRON_PERMISSIONS.has(permission));
  }
});

test('buildContentSecurityPolicy keeps a restrictive default-src', () => {
  const csp = buildContentSecurityPolicy();
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test('buildContentSecurityPolicy allows Google Fonts to match enhanced-index.html', () => {
  const csp = buildContentSecurityPolicy();
  assert.match(csp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
});