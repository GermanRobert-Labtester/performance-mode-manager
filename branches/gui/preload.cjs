const { contextBridge, ipcRenderer, webFrame } = require('electron');

function bridgeMethod(methodName) {
  return (...args) => ipcRenderer.invoke(methodName, ...args);
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;

contextBridge.exposeInMainWorld('api', {
  getServices: bridgeMethod('getServices'),
  getProcesses: bridgeMethod('getProcesses'),
  getSystemStats: bridgeMethod('getSystemStats'),
  getExtendedStats: bridgeMethod('getExtendedStats'),
  stopService: bridgeMethod('stopService'),
  startService: bridgeMethod('startService'),
  killProcess: bridgeMethod('killProcess'),
  applyProfile: bridgeMethod('applyProfile'),
  setCPUGovernor: bridgeMethod('setCPUGovernor'),
  setSwappiness: bridgeMethod('setSwappiness'),
  setTurboBoost: bridgeMethod('setTurboBoost'),
  getDiagnosticFindings: bridgeMethod('getDiagnosticFindings'),
  applyDiagnosisFix: bridgeMethod('applyDiagnosisFix'),
  // Zoom stays in the preload (webFrame is renderer-local state, not a
  // privileged operation) with hard clamps so bad input can't blank the UI.
  setZoomFactor: (factor) => {
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(factor) || 1));
    webFrame.setZoomFactor(clamped);
    return clamped;
  },
  getZoomFactor: () => webFrame.getZoomFactor(),
});
