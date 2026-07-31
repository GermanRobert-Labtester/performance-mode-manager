// Browser window creation and security header installation for the Electron main process.
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  session,
  type BrowserWindowConstructorOptions,
  type Session,
} from 'electron';
import { error as logError } from './log.js';
import {
  buildContentSecurityPolicy,
  buildSecurityResponseHeaders,
  installSessionPermissionGuards,
} from './security-policy.js';

export type RequiredWebPreferences = {
  nodeIntegration: false;
  contextIsolation: true;
  sandbox: true;
  webSecurity: true;
  allowRunningInsecureContent?: false;
  preload: string;
};

export function asRecord(value: unknown): object | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

export function assertSecureWebPreferences(prefs: unknown): asserts prefs is RequiredWebPreferences {
  const record = asRecord(prefs);
  if (!record) throw new Error('webPreferences missing');
  const nodeIntegration = Reflect.get(record, 'nodeIntegration');
  const contextIsolation = Reflect.get(record, 'contextIsolation');
  const sandbox = Reflect.get(record, 'sandbox');
  const webSecurity = Reflect.get(record, 'webSecurity');
  const preload = Reflect.get(record, 'preload');
  if (nodeIntegration !== false) throw new Error('nodeIntegration must be false');
  if (contextIsolation !== true) throw new Error('contextIsolation must be true');
  if (sandbox !== true) throw new Error('sandbox must be true');
  if (webSecurity === false) throw new Error('webSecurity must not be false');
  if (typeof preload !== 'string' || !preload) throw new Error('preload path required');
}

let headersHooked = false;

export function installSecurityHeaders(ses: Session): void {
  if (headersHooked) return;
  headersHooked = true;
  installSessionPermissionGuards(ses);
  const csp = buildContentSecurityPolicy();
  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) };
    Object.assign(headers, buildSecurityResponseHeaders(csp));
    callback({ responseHeaders: headers });
  });
}

export interface CreateWindowOptions {
  readonly dirname: string;
  readonly setMainWindow: (win: BrowserWindow | null) => void;
  readonly getMainWindow: () => BrowserWindow | null;
}

export function createWindow({ dirname, setMainWindow, getMainWindow }: CreateWindowOptions): void {
  const webPreferences: BrowserWindowConstructorOptions['webPreferences'] & RequiredWebPreferences = {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    preload: path.join(dirname, 'preload.cjs'),
  };
  assertSecureWebPreferences(webPreferences);
  installSecurityHeaders(session.defaultSession);

  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences,
    icon: path.join(dirname, '../../assets/icon.png'),
    show: false,
  });
  setMainWindow(mainWindow);

  mainWindow.once('ready-to-show', () => getMainWindow()?.show());

  const getLastWebPreferences = Reflect.get(mainWindow.webContents, 'getLastWebPreferences');
  const applied: unknown = typeof getLastWebPreferences === 'function'
    ? Reflect.apply(getLastWebPreferences, mainWindow.webContents, [])
    : null;
  const appliedRecord = asRecord(applied);
  if (appliedRecord && 'sandbox' in appliedRecord) {
    assertSecureWebPreferences({
      nodeIntegration: Reflect.get(appliedRecord, 'nodeIntegration'),
      contextIsolation: Reflect.get(appliedRecord, 'contextIsolation'),
      sandbox: Reflect.get(appliedRecord, 'sandbox'),
      webSecurity: Reflect.get(appliedRecord, 'webSecurity') !== false,
      preload: webPreferences.preload,
    });
  }

  const indexPath = path.join(dirname, 'enhanced-index.html');
  mainWindow.loadFile(indexPath)
    .catch(err => logError(`Failed to load renderer bundle ${indexPath}:`, err));

  const debugMenu = !app.isPackaged || process.env.PMM_DEBUG === '1';
  const viewSubmenu = debugMenu
    ? [
        { role: 'reload' as const },
        { role: 'forceReload' as const },
        { role: 'toggleDevTools' as const },
      ]
    : [
        { role: 'reload' as const },
      ];
  const menu = Menu.buildFromTemplate([
    { label: 'File', submenu: [{ role: 'quit' }] },
    { label: 'View', submenu: viewSubmenu },
  ]);
  Menu.setApplicationMenu(menu);

  mainWindow.on('closed', () => {
    setMainWindow(null);
  });
}
