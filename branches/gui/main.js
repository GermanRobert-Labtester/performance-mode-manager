import { app, BrowserWindow, Menu, ipcMain } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import monitor from '../shared/monitoring/monitor-service.js';
import tuning from '../shared/tuning/tuning-service.js';
import diagnosis from '../shared/diagnosis/diagnosis-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONITOR_METHODS = ['getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats'];
const TUNING_METHODS = [
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'setCPUGovernor', 'setSwappiness', 'setTurboBoost'
];

for (const method of MONITOR_METHODS) {
  ipcMain.handle(method, (event, ...args) => monitor[method](...args));
}
for (const method of TUNING_METHODS) {
  ipcMain.handle(method, (event, ...args) => tuning[method](...args));
}
// Finding.suggestedFix.action is a closure, and Electron's IPC serializes
// return values with the structured clone algorithm, which cannot carry
// functions across the process boundary — sending the raw Finding[] here
// throws a clone error in the renderer. Strip action down to just the label
// the UI needs to render the button; applyDiagnosisFix re-resolves the
// actual action server-side by id, so the renderer never needs it directly.
ipcMain.handle('getDiagnosticFindings', async () => {
  const findings = await diagnosis.getFindings();
  return findings.map(f => ({
    id: f.id,
    severity: f.severity,
    title: f.title,
    detail: f.detail,
    suggestedFix: f.suggestedFix ? { label: f.suggestedFix.label } : undefined
  }));
});
ipcMain.handle('applyDiagnosisFix', (event, findingId) => diagnosis.applyFix(findingId));

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs')
    },
    icon: path.join(__dirname, '../../assets/icon.png')
  });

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
