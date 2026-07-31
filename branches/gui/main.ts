import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, shell } from 'electron';
import { createWindow as createAppWindow } from './main-window.js';
import { createTrayManager } from './tray.js';
import type { TrayManager } from './tray.js';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
import { readFileSync } from 'fs';
import {
  createKdeThemeSourceForMain,
  registerAllIpc,
  safetyService,
  profilesAutomationService,
  psiTrigger,
  cgroupLimits,
  diagnosis,
  tuning,
} from './main-ipc.js';
export type { MainProcessDependencies } from './main-ipc.js';
import { createDesktopNotifier } from './desktop-notify.js';
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { readJsonFileSync } from '../shared/safe-json.js';
import { warn as logWarn } from '../shared/log.js';
import { scheduleDeferredVerificationsOnStartup } from '../shared/verification/startup-deferred.js';
import { sensitiveAuth } from '../shared/tuning/sensitive-auth.js';
import {
  DISABLED_BLINK_FEATURES,
  installNavigationGuards,
} from './security-policy.js';
import { wirePsiTrigger } from './main-psi.js';

// SEC-01: Invalidate any soft sudo/auth cache synchronously before IPC or
// privileged work can run.
sensitiveAuth.resetSessionSafetyDefaults();

if (!app.isReady()) {
  app.commandLine.appendSwitch('disable-blink-features', DISABLED_BLINK_FEATURES);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

installNavigationGuards({
  app,
  openExternal: (url: string) => shell.openExternal(url),
  bundleDirUrl: pathToFileURL(`${__dirname}/`).href,
  logWarn,
});

const TRANSLATIONS = Object.freeze(Object.fromEntries(['en', 'ar'].map(locale => {
  const filePath = path.join(__dirname, 'locales', `${locale}.json`);
  const catalogue = readJsonFileSync(readFileSync, filePath, {}, { label: `locale:${locale}` });
  return [locale, catalogue && typeof catalogue === 'object' ? catalogue : {}];
})));

let mainWindow: BrowserWindow | null = null;
let trayManager: TrayManager | null = null;
let doNotDisturb = false;

const kdeThemeSource = createKdeThemeSourceForMain(() => mainWindow);

registerAllIpc(ipcMain, {
  getMainWindow: () => mainWindow,
  translations: TRANSLATIONS,
  setDoNotDisturb: (enabled) => { doNotDisturb = enabled; },
  logWarn,
}, kdeThemeSource);

const notifier = createDesktopNotifier({
  getWindow: () => mainWindow ?? undefined,
  isDoNotDisturb: () => doNotDisturb,
});

function createWindow(): void {
  createAppWindow({
    dirname: __dirname,
    setMainWindow: (win) => { mainWindow = win; },
    getMainWindow: () => mainWindow,
  });
}

wirePsiTrigger({ psiTrigger, getMainWindow: () => mainWindow });

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else {
      createWindow();
    }
  });
}

function trayProfiles(): { key: string; name: string }[] {
  return Object.keys(PROFILES).flatMap((key) => {
    const profile: unknown = Reflect.get(PROFILES, key);
    const valid = typeof profile === 'object'
      && profile !== null
      && 'name' in profile
      && typeof profile.name === 'string';
    return valid ? [{ key, name: profile.name as string }] : [];
  });
}

app.on('ready', () => {
  if (!gotSingleInstanceLock) return;
  sensitiveAuth.resetSessionSafetyDefaults();
  createWindow();
  trayManager = createTrayManager({
    Tray,
    Menu,
    nativeImage,
    app,
    iconPath: path.join(__dirname, '../../assets/icon.png'),
    getHealth: async () => {
      const findings = await diagnosis.getFindings().catch(() => []);
      return findings.map(f => ({ level: f.severity, message: f.title ?? f.id }));
    },
    onShow: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    profiles: trayProfiles(),
    onApplyProfile: (key) => {
      const profile = Reflect.get(PROFILES, key);
      if (typeof profile !== 'object' || profile === null) return;
      tuning.applyProfile(profile, key).catch(err => logWarn('Tray profile apply failed:', err));
    },
  });
  psiTrigger.start();
  kdeThemeSource.start();
  safetyService.startup()
    .then(recovery => {
      if (typeof recovery?.recovered === 'number' && recovery.recovered > 0) {
        logWarn(`Safety startup recovery: ${recovery.recovered} interrupted transaction(s) restored`);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('safety-recovery-complete', recovery);
        }
      }
    })
    .catch(err => logWarn('Safety startup recovery failed:', err));
  profilesAutomationService.startup()
    .catch(err => logWarn('Profiles automation startup failed:', err));
  cgroupLimits.reclaimDeadLimits().catch(err => logWarn('cgroup reclaim failed:', err));
  scheduleDeferredVerificationsOnStartup({
    notify: payload => {
      const passed = payload.status === 'passed';
      notifier.notify({
        title: passed ? 'Post-reboot verification passed' : 'Post-reboot verification failed',
        body: `${payload.actionId}: ${payload.verification?.summary ?? payload.status}`,
        urgency: passed ? 'normal' : 'critical',
        actionLabel: 'View Details',
      });
    },
  });
});

app.on('will-quit', () => {
  trayManager?.destroy?.();
  psiTrigger.stop();
  kdeThemeSource.stop();
  safetyService.shutdown();
  profilesAutomationService.shutdown();
});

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
