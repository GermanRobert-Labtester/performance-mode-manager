// Privileged Web API hardening for the Electron GUI.
// The app never uses navigator.bluetooth/usb/serial/hid/gpu, etc. Audit scanners
// often flag unrelated strings ("bluetooth" systemd services, "GPU" monitoring,
// "USB tethering" copy) as WebBluetooth/WebGPU/WebUSB — this module is the
// real enforcement layer.

export const DENIED_ELECTRON_PERMISSIONS = Object.freeze(new Set([
  'bluetooth',
  'usb',
  'serial',
  'hid',
  'nfc',
  'midi',
  'midiSysex',
  'display-capture',
  'media',
  'geolocation',
  'notifications',
  'pointerLock',
  'fullscreen',
  'openExternal',
  'window-management',
  'fileSystem',
  'clipboard-read',
  'mediaKeySystem',
  'unknown'
]));

// The only Web-platform permission the app itself needs: the Copy buttons
// (Codex exports, command palette, governance report) call
// navigator.clipboard.writeText, which Chromium gates behind
// 'clipboard-sanitized-write'. Reading the clipboard stays denied — writing a
// string the user just asked to copy is not a privacy surface, reading is.
export const ALLOWED_ELECTRON_PERMISSIONS = Object.freeze(new Set([
  'clipboard-sanitized-write'
]));

export const DISABLED_BLINK_FEATURES = Object.freeze([
  'WebBluetooth',
  'WebUSB',
  'WebSerial',
  'WebHID',
  'WebNFC',
  'WebGPU',
  'WebCodecs',
  'WebTransport',
  'WebNN'
].join(','));

export const PERMISSIONS_POLICY = Object.freeze([
  'accelerometer=()',
  'bluetooth=()',
  'camera=()',
  'geolocation=()',
  'gyroscope=()',
  'hid=()',
  'magnetometer=()',
  'microphone=()',
  'midi=()',
  'payment=()',
  'serial=()',
  'usb=()',
  'web-share=()',
  'xr-spatial-tracking=()'
].join(', '));

// Deny by default: a permission name this build has never heard of (Chromium
// adds new ones regularly) must not slip through just because it postdates the
// deny list. The deny list stays load-bearing so a permission can never be
// granted by merely adding it to the allow list without removing it here too.
export function shouldDenyPermission(permission) {
  const name = String(permission ?? '');
  if (DENIED_ELECTRON_PERMISSIONS.has(name)) return true;
  return !ALLOWED_ELECTRON_PERMISSIONS.has(name);
}

export function buildContentSecurityPolicy() {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

export function buildSecurityResponseHeaders(csp = buildContentSecurityPolicy()) {
  return {
    'Content-Security-Policy': [csp],
    'X-Content-Type-Options': ['nosniff'],
    'X-Frame-Options': ['DENY'],
    'Referrer-Policy': ['no-referrer'],
    'Permissions-Policy': [PERMISSIONS_POLICY]
  };
}

export function installSessionPermissionGuards(session) {
  if (!session || typeof session.setPermissionRequestHandler !== 'function') {
    return;
  }

  session.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(!shouldDenyPermission(permission));
  });

  if (typeof session.setPermissionCheckHandler === 'function') {
    session.setPermissionCheckHandler((_webContents, permission) => !shouldDenyPermission(permission));
  }
}