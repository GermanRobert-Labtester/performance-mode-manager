import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_ELECTRON_PERMISSIONS,
  DENIED_ELECTRON_PERMISSIONS,
  DISABLED_BLINK_FEATURES,
  PERMISSIONS_POLICY,
  buildContentSecurityPolicy,
  buildSecurityResponseHeaders,
  classifyNavigation,
  installNavigationGuards,
  isSafeExternalUrl,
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
  assert.match(csp, /img-src 'self' data:/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test('buildContentSecurityPolicy allows Google Fonts to match enhanced-index.html', () => {
  const csp = buildContentSecurityPolicy();
  assert.match(csp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
});
test('isSafeExternalUrl accepts only http(s), so openExternal cannot launch other handlers', () => {
  for (const url of ['https://example.com/x', 'http://example.com']) {
    assert.equal(isSafeExternalUrl(url), true, `expected ${url} to be allowed`);
  }
  for (const url of [
    'file:///etc/shadow',
    'javascript:alert(1)',
    'data:text/html,<script>x</script>',
    'ms-settings:',
    'vscode://x',
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(isSafeExternalUrl(url), false, `expected ${String(url)} to be refused`);
  }
});

test('classifyNavigation keeps in-app navigation inside the bundle directory', () => {
  const bundle = 'file:///opt/pmm/branches/gui/';
  assert.equal(classifyNavigation('file:///opt/pmm/branches/gui/enhanced-index.html', bundle), 'allow');
  assert.equal(classifyNavigation('file:///opt/pmm/branches/gui/sub/page.html', bundle), 'allow');
  // A missing trailing slash on the bundle URL must not change the verdict.
  assert.equal(classifyNavigation('file:///opt/pmm/branches/gui/enhanced-index.html', 'file:///opt/pmm/branches/gui'), 'allow');
});

test('classifyNavigation blocks escapes from the bundle directory, including encoded traversal', () => {
  const bundle = 'file:///opt/pmm/branches/gui/';
  for (const url of [
    'file:///etc/shadow',
    'file:///opt/pmm/branches/gui/../../../etc/shadow',
    'file:///opt/pmm/branches/gui/%2e%2e/%2e%2e/etc/shadow',
    'file:///opt/pmm/branches/gui-evil/index.html',
  ]) {
    assert.equal(classifyNavigation(url, bundle), 'block', `expected ${url} to be blocked`);
  }
});

test('classifyNavigation routes http(s) out to the browser and refuses everything else', () => {
  const bundle = 'file:///opt/pmm/branches/gui/';
  assert.equal(classifyNavigation('https://pcsupport.lenovo.com/downloads', bundle), 'external');
  assert.equal(classifyNavigation('http://example.com', bundle), 'external');
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'not a url', '', null, undefined]) {
    assert.equal(classifyNavigation(url, bundle), 'block', `expected ${String(url)} to be blocked`);
  }
  assert.equal(classifyNavigation('file:///opt/pmm/branches/gui/x.html', null), 'block');
});

type NavigateListener = (event: { preventDefault(): void }, url: string) => void;
type WindowOpenHandler = (details: { url: string }) => { action: 'deny' };

interface GuardHarness {
  readonly opened: string[];
  readonly warnings: string[];
  navigate: NavigateListener;
  openWindow: WindowOpenHandler;
}

/** Wire installNavigationGuards to test doubles and hand back what it registered. */
function harness(openExternal: (url: string) => unknown): GuardHarness {
  const opened: string[] = [];
  const warnings: string[] = [];
  let navigate: NavigateListener | null = null;
  let openWindow: WindowOpenHandler | null = null;

  const contents = {
    on: (event: 'will-navigate', listener: NavigateListener): void => {
      if (event === 'will-navigate') navigate = listener;
    },
    setWindowOpenHandler: (handler: WindowOpenHandler): void => { openWindow = handler; },
  };

  installNavigationGuards({
    app: {
      on: (event: 'web-contents-created', listener: (e: unknown, c: typeof contents) => void): void => {
        if (event === 'web-contents-created') listener({}, contents);
      },
    },
    openExternal: (url: string) => { opened.push(url); return openExternal(url); },
    bundleDirUrl: 'file:///opt/pmm/branches/gui/',
    logWarn: (...args: unknown[]) => warnings.push(args.map(String).join(' ')),
  });

  assert.ok(navigate, 'will-navigate listener was not registered');
  assert.ok(openWindow, 'window open handler was not registered');
  return { opened, warnings, navigate, openWindow };
}

test('installNavigationGuards blocks in-app navigation and sends external links to the browser', () => {
  const { opened, navigate, openWindow } = harness(() => undefined);
  let prevented = 0;
  const event = { preventDefault: () => { prevented += 1; } };

  // In-bundle navigation proceeds untouched.
  navigate(event, 'file:///opt/pmm/branches/gui/enhanced-index.html');
  assert.equal(prevented, 0);
  assert.deepEqual(opened, []);

  // Remote navigation is stopped and handed to the browser instead.
  navigate(event, 'https://pcsupport.lenovo.com/downloads');
  assert.equal(prevented, 1);
  assert.deepEqual(opened, ['https://pcsupport.lenovo.com/downloads']);

  // A local file outside the bundle is stopped and NOT opened anywhere.
  navigate(event, 'file:///etc/shadow');
  assert.equal(prevented, 2);
  assert.deepEqual(opened, ['https://pcsupport.lenovo.com/downloads']);

  // target="_blank" never creates a second Electron window.
  assert.deepEqual(openWindow({ url: 'https://example.com' }), { action: 'deny' });
  assert.deepEqual(opened, ['https://pcsupport.lenovo.com/downloads', 'https://example.com']);
  assert.deepEqual(openWindow({ url: 'javascript:alert(1)' }), { action: 'deny' });
  assert.equal(opened.length, 2, 'a javascript: URL must not reach openExternal');
});

test('installNavigationGuards survives an openExternal that throws', () => {
  const { warnings, navigate } = harness(() => { throw new Error('no browser'); });
  navigate({ preventDefault: () => {} }, 'https://example.com');
  assert.equal(warnings.some(w => w.includes('openExternal failed')), true);
});
