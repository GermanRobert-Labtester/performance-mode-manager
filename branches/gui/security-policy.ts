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

interface PermissionSession {
  setPermissionRequestHandler(
    handler: (webContents: unknown, permission: unknown, callback: (allowed: boolean) => void) => void,
  ): void;
  setPermissionCheckHandler?(
    handler: (webContents: unknown, permission: unknown) => boolean,
  ): void;
}

// Deny by default: a permission name this build has never heard of (Chromium
// adds new ones regularly) must not slip through just because it postdates the
// deny list. The deny list stays load-bearing so a permission can never be
// granted by merely adding it to the allow list without removing it here too.
export function shouldDenyPermission(permission: unknown): boolean {
  const name = String(permission ?? '');
  if (DENIED_ELECTRON_PERMISSIONS.has(name)) return true;
  return !ALLOWED_ELECTRON_PERMISSIONS.has(name);
}

export function buildContentSecurityPolicy(): string {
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

export function buildSecurityResponseHeaders(
  csp = buildContentSecurityPolicy(),
): Record<string, string[]> {
  return {
    'Content-Security-Policy': [csp],
    'X-Content-Type-Options': ['nosniff'],
    'X-Frame-Options': ['DENY'],
    'Referrer-Policy': ['no-referrer'],
    'Permissions-Policy': [PERMISSIONS_POLICY]
  };
}

/**
 * Only http(s) may be handed to the user's browser. `shell.openExternal` will
 * launch whatever handler the OS has registered for a scheme, so `file:`,
 * `javascript:` and custom URI schemes must never reach it.
 */
export function isSafeExternalUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

export type NavigationVerdict = 'allow' | 'external' | 'block';

/**
 * The renderer is a local bundle holding a privileged IPC bridge (sysfs writes,
 * pkexec). Letting it navigate to remote content would hand that bridge to
 * whatever loaded, so in-app navigation is confined to the bundle directory,
 * http(s) is offered to the user's real browser instead, and everything else is
 * refused outright.
 */
function isFileWithinBundle(target: URL, base: URL): boolean {
  if (target.protocol !== 'file:' || base.protocol !== 'file:') return false;
  // `new URL` already collapses traversal, including the percent-encoded `%2e%2e`
  // form, so the prefix test below is what actually confines the path. Paths are
  // compared decoded so that an encoded bundle directory still matches, and the
  // parent-segment check is a backstop in case a host ever parses less strictly.
  let targetPath: string;
  let basePath: string;
  try {
    targetPath = decodeURIComponent(target.pathname);
    basePath = decodeURIComponent(base.pathname);
  } catch {
    return false;
  }
  if (targetPath.split('/').includes('..')) return false;
  return targetPath.startsWith(basePath);
}

export function classifyNavigation(targetUrl: unknown, bundleDirUrl: unknown): NavigationVerdict {
  if (typeof targetUrl !== 'string' || typeof bundleDirUrl !== 'string') return 'block';

  let target: URL;
  let base: URL;
  try {
    target = new URL(targetUrl);
    base = new URL(bundleDirUrl.endsWith('/') ? bundleDirUrl : `${bundleDirUrl}/`);
  } catch {
    return 'block';
  }

  if (target.protocol === 'https:' || target.protocol === 'http:') return 'external';
  return isFileWithinBundle(target, base) ? 'allow' : 'block';
}

interface GuardedWebContents {
  on(event: 'will-navigate', listener: (event: { preventDefault(): void }, url: string) => void): void;
  setWindowOpenHandler?(handler: (details: { url: string }) => { action: 'deny' }): void;
}

export interface NavigationGuardDeps {
  readonly app: {
    on(event: 'web-contents-created', listener: (event: unknown, contents: GuardedWebContents) => void): void;
  };
  /** `shell.openExternal`, or a stand-in under test. */
  readonly openExternal: (url: string) => unknown;
  /** `file://` URL of the directory the renderer bundle is loaded from. */
  readonly bundleDirUrl: string;
  readonly logWarn?: (...args: unknown[]) => void;
}

/**
 * Electron creates no navigation restrictions of its own: without this, a link
 * in rendered system data (the OEM firmware support URL, for one) would either
 * replace the app with a remote page or spawn a second window.
 */
export function installNavigationGuards({
  app,
  openExternal,
  bundleDirUrl,
  logWarn,
}: NavigationGuardDeps): void {
  const toBrowser = (url: string): void => {
    if (!isSafeExternalUrl(url)) {
      logWarn?.('Blocked external navigation to a non-http(s) URL:', url);
      return;
    }
    try {
      const opened: unknown = openExternal(url);
      if (opened instanceof Promise) opened.catch(error => logWarn?.('openExternal failed:', error));
    } catch (error) {
      logWarn?.('openExternal failed:', error);
    }
  };

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      const verdict = classifyNavigation(url, bundleDirUrl);
      if (verdict === 'allow') return;
      event.preventDefault();
      if (verdict === 'external') toBrowser(url);
      else logWarn?.('Blocked in-app navigation:', url);
    });

    // Nothing in this app legitimately opens a second window; `target="_blank"`
    // links belong in the user's browser.
    contents.setWindowOpenHandler?.(({ url }) => {
      toBrowser(url);
      return { action: 'deny' };
    });
  });
}

export function installSessionPermissionGuards(session: PermissionSession | null | undefined): void {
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
