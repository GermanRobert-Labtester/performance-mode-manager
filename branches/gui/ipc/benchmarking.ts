// Benchmarking and verification IPC.

import type { IpcRegistrar } from './contracts.js';
import {
  handleBenchmarkCompare,
  handleBenchmarkHistory,
  handleBenchmarkRunProfileAb,
  handleBenchmarkRunSuite,
  handleBenchmarkRunThermalSoak,
  resolveBenchmarkProfiles,
  type ResolvedBenchmarkProfile,
} from './benchmarkingHandlers.js';

export type { ResolvedBenchmarkProfile };
export { resolveBenchmarkProfiles };

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('benchmarkRunSuite', (_event, options) => handleBenchmarkRunSuite(deps, options));
  ipcMain.handle('benchmarkRunProfileAb', (_event, options) => handleBenchmarkRunProfileAb(deps, options));
  ipcMain.handle('benchmarkRunThermalSoak', (_event, options) => handleBenchmarkRunThermalSoak(deps, options));
  ipcMain.handle('benchmarkHistory', (_event, limit) => handleBenchmarkHistory(deps, limit));
  ipcMain.handle('benchmarkCompare', (_event, payload) => handleBenchmarkCompare(deps, payload));
};
