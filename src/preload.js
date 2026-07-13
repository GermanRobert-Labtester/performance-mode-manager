import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  getServices: () => ipcRenderer.invoke('get-services'),
  getProcesses: () => ipcRenderer.invoke('get-processes'),
  getSystemStats: () => ipcRenderer.invoke('get-system-stats'),
  stopService: (name) => ipcRenderer.invoke('stop-service', name),
  startService: (name) => ipcRenderer.invoke('start-service', name),
  killProcess: (pid) => ipcRenderer.invoke('kill-process', pid),
  applyProfile: (profile) => ipcRenderer.invoke('apply-profile', profile),
  onStatsUpdate: (callback) => ipcRenderer.on('stats-update', callback)
});
