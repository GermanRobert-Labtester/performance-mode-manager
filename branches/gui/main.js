import { app, BrowserWindow, Menu, ipcMain, session } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import { readFileSync } from 'fs';
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';
import { applyDiagnosisFix } from '../shared/apply-fix.js';
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { readJsonFileSync } from '../shared/safe-json.js';
import {
  asServiceName, asPid, asProfileKey, asFindingId, asCustomProfile, safeIpc, ipcError
} from '../shared/ipc-validate.js';
import { sanitizeErrorMessage } from '../shared/safe-path.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TRANSLATIONS = Object.freeze(Object.fromEntries(['en', 'ar'].map(locale => {
  const filePath = path.join(__dirname, 'locales', `${locale}.json`);
  const catalogue = readJsonFileSync(readFileSync, filePath, {}, { label: `locale:${locale}` });
  return [locale, catalogue && typeof catalogue === 'object' ? catalogue : {}];
})));

const REQUIRED_WEB_PREFS = Object.freeze({
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true
});

function assertSecureWebPreferences(prefs) {
  for (const [key, expected] of Object.entries(REQUIRED_WEB_PREFS)) {
    if (prefs?.[key] !== expected) {
      throw new Error(`Insecure BrowserWindow webPreferences.${key}: expected ${expected}, got ${prefs?.[key]}`);
    }
  }
  if (!prefs?.preload || typeof prefs.preload !== 'string') {
    throw new Error('BrowserWindow must use a preload script with contextIsolation');
  }
}

// --- IPC: read-only monitoring (no args) --------------------------------------
const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'];
for (const method of MONITOR_METHODS) {
  ipcMain.handle(method, async () => {
    try {
      return await monitor[method]();
    } catch (error) {
      console.warn(`IPC ${method} failed:`, sanitizeErrorMessage(error));
      // Stable empty fallbacks so the renderer never crashes on main-side errors.
      if (method === 'getServices' || method === 'getProcesses') return [];
      if (method === 'getSystemStats') {
        return { cpu: 0, ram: 0, gpu: 0, power: 0, temp: 0, timestamp: Date.now() };
      }
      return { timestamp: Date.now() };
    }
  });
}

ipcMain.handle('stopService', (event, name) => safeIpc(async () => {
  const service = asServiceName(name);
  if (!service) return ipcError('Service is not allowed');
  return tuning.stopService(service);
}));

ipcMain.handle('startService', (event, name) => safeIpc(async () => {
  const service = asServiceName(name);
  if (!service) return ipcError('Service is not allowed');
  return tuning.startService(service);
}));

ipcMain.handle('killProcess', (event, pid) => safeIpc(async () => {
  const safePid = asPid(pid);
  if (safePid == null) return ipcError('Invalid or protected PID');
  return tuning.killProcess(safePid);
}));

ipcMain.handle('getCurrentProfileKey', async () => {
  try {
    return tuning.getCurrentProfileKey();
  } catch (error) {
    console.warn('IPC getCurrentProfileKey failed:', sanitizeErrorMessage(error));
    return null;
  }
});

ipcMain.handle('applyProfile', (event, submittedProfile, profileKey) => safeIpc(async () => {
  const key = asProfileKey(profileKey);
  // Built-in profiles are resolved in the main process. The renderer may only
  // submit a profile object for Custom mode, which is still validated by the
  // tuning layer before any host mutation occurs.
  if (key && key !== 'custom') {
    const profile = PROFILES[key];
    if (!profile) return ipcError(`Unknown profile: ${key}`);
    return tuning.applyProfile(profile, key);
  }
  const custom = asCustomProfile(submittedProfile);
  if (!custom) return ipcError('Invalid custom profile payload');
  return tuning.applyProfile(custom, key ?? 'custom');
}));

// Finding.suggestedFix is a plain {label, type, params} descriptor (not a
// closure), so it's already IPC-safe and needs no sanitizing before crossing
// to the renderer. Resolving a fix into an actual Tuning call happens in
// apply-fix.js, not in DiagnosisService — Diagnosis stays read-only.
ipcMain.handle('getDiagnosticFindings', async () => {
  try {
    return await diagnosis.getFindings();
  } catch (error) {
    console.warn('IPC getDiagnosticFindings failed:', sanitizeErrorMessage(error));
    return [];
  }
});

ipcMain.handle('applyDiagnosisFix', (event, findingId) => safeIpc(async () => {
  const id = asFindingId(findingId);
  if (!id) return ipcError('Invalid finding id');
  return applyDiagnosisFix(id);
}));

ipcMain.handle('getTranslations', () => TRANSLATIONS);

let mainWindow;
let headersHooked = false;

function installSecurityHeaders(ses) {
  if (headersHooked) return;
  headersHooked = true;
  // Content-Security-Policy and hardening headers for every local response.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) };
    headers['Content-Security-Policy'] = [csp];
    headers['X-Content-Type-Options'] = ['nosniff'];
    headers['X-Frame-Options'] = ['DENY'];
    headers['Referrer-Policy'] = ['no-referrer'];
    headers['Permissions-Policy'] = ['camera=(), microphone=(), geolocation=()'];
    callback({ responseHeaders: headers });
  });
}

function createWindow() {
  const webPreferences = {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    preload: path.join(__dirname, 'preload.cjs')
  };
  // Fail closed if a future edit weakens the sandbox contract.
  assertSecureWebPreferences(webPreferences);
  installSecurityHeaders(session.defaultSession);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences,
    icon: path.join(__dirname, '../../assets/icon.png'),
    show: false
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // Runtime verification against what Electron actually applied.
  const applied = mainWindow.webContents?.getLastWebPreferences?.() ?? null;
  if (applied && typeof applied === 'object' && 'sandbox' in applied) {
    assertSecureWebPreferences({
      nodeIntegration: applied.nodeIntegration,
      contextIsolation: applied.contextIsolation,
      sandbox: applied.sandbox,
      webSecurity: applied.webSecurity !== false,
      preload: webPreferences.preload
    });
  }

  const indexPath = path.join(__dirname, 'enhanced-index.html');
  mainWindow.loadFile(indexPath);

  const menu = Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' }
      ]
    }
  ]);
  Menu.setApplicationMenu(menu);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
