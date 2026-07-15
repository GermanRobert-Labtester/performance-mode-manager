const { contextBridge, ipcRenderer, webFrame } = require('electron');

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ALLOWED_CHANNELS = new Set([
  'getServices', 'getProcesses', 'getSystemStats', 'getExtendedStats',
  'stopService', 'startService', 'killProcess', 'applyProfile',
  'getCurrentProfileKey', 'getDiagnosticFindings', 'applyDiagnosisFix',
  'getTranslations'
]);

function invoke(channel, ...args) {
  if (!ALLOWED_CHANNELS.has(channel)) {
    return Promise.reject(new Error(`Blocked IPC channel: ${channel}`));
  }
  // Cap arity so a buggy caller cannot flood the main process with huge arg lists.
  if (args.length > 4) {
    return Promise.reject(new Error('Too many IPC arguments'));
  }
  return ipcRenderer.invoke(channel, ...args);
}

contextBridge.exposeInMainWorld('api', {
  getServices: () => invoke('getServices'),
  getProcesses: () => invoke('getProcesses'),
  getSystemStats: () => invoke('getSystemStats'),
  getExtendedStats: () => invoke('getExtendedStats'),
  stopService: (name) => invoke('stopService', name),
  startService: (name) => invoke('startService', name),
  killProcess: (pid) => invoke('killProcess', pid),
  applyProfile: (profile, key) => invoke('applyProfile', profile, key),
  getCurrentProfileKey: () => invoke('getCurrentProfileKey'),
  getDiagnosticFindings: () => invoke('getDiagnosticFindings'),
  applyDiagnosisFix: (id) => invoke('applyDiagnosisFix', id),
  getTranslations: () => invoke('getTranslations'),
  // Zoom stays in the preload (webFrame is renderer-local state, not a
  // privileged operation) with hard clamps so bad input can't blank the UI.
  setZoomFactor: (factor) => {
    const numeric = Number(factor);
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number.isFinite(numeric) ? numeric : 1));
    webFrame.setZoomFactor(clamped);
    return clamped;
  },
  getZoomFactor: () => webFrame.getZoomFactor(),
});
