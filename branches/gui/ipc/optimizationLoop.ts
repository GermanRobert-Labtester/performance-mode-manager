// Optimization loop IPC — Measure → Recommend → Preview → Apply → Verify → Rollback.

import type { IpcRegistrar } from './contracts.js';
import {
  handleApply,
  handleBisect,
  handleBisectAdvance,
  handleBootLab,
  handleFullCycle,
  handleHistory,
  handleMeasure,
  handlePreview,
  handleProviders,
  handleRecommend,
  handleVerify,
} from './optimizationLoopHandlers.js';

export {
  normalizeLoopFindings,
  normalizeLoopProcesses,
  normalizeLoopStats,
} from './optimizationLoopNormalize.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { optimizationLoop, safeIpc } = deps;

  ipcMain.handle('optimizationLoopMeasure', () => handleMeasure(deps));
  ipcMain.handle('optimizationLoopRecommend', () => handleRecommend(deps));
  ipcMain.handle('optimizationLoopPreview', (_event, fix) => handlePreview(deps, fix));
  ipcMain.handle('optimizationLoopApply', (_event, fix) => handleApply(deps, fix));
  ipcMain.handle('optimizationLoopVerify', (_event, sessionId) => handleVerify(deps, sessionId));
  ipcMain.handle('optimizationLoopRollback', () =>
    safeIpc(async () => optimizationLoop.rollback()));
  ipcMain.handle('optimizationLoopFullCycle', (_event, fix) => handleFullCycle(deps, fix));
  ipcMain.handle('optimizationLoopHistory', (_event, limit) => handleHistory(deps, limit));
  ipcMain.handle('optimizationLoopRegression', () =>
    safeIpc(async () => optimizationLoop.analyseRegression()));
  ipcMain.handle('optimizationLoopBisect', (_event, window) => handleBisect(deps, window));
  ipcMain.handle('optimizationLoopBisectAdvance', (_event, payload, verdict) =>
    handleBisectAdvance(deps, payload, verdict));
  ipcMain.handle('optimizationLoopProviders', () => handleProviders(deps));
  ipcMain.handle('optimizationLoopBootLab', () => handleBootLab(deps));
};
