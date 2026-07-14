import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  getServices: () => ipcRenderer.invoke('getServices'),
  getProcesses: () => ipcRenderer.invoke('getProcesses'),
  getSystemStats: () => ipcRenderer.invoke('getSystemStats'),
  stopService: (name) => ipcRenderer.invoke('stopService', name),
  startService: (name) => ipcRenderer.invoke('startService', name),
  killProcess: (pid) => ipcRenderer.invoke('killProcess', pid),
  applyProfile: (profile) => ipcRenderer.invoke('applyProfile', profile),
  onStatsUpdate: (callback) => ipcRenderer.on('stats-update', callback)
});
