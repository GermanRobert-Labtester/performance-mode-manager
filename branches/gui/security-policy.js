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
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'unknown'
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

export function shouldDenyPermission(permission) {
  return DENIED_ELECTRON_PERMISSIONS.has(String(permission ?? ''));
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