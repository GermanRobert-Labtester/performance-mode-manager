import {
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
  DEFAULT_SUDO_CACHE_PRESET_ID,
  DEFAULT_SUDO_CACHE_SCOPE,
} from '../../shared/qol/developer-settings.js';
import type { IpcRegistrar } from './contracts.js';
import {
  getSessionAuthPolicy,
  resetSessionAuthPolicy,
  sessionPolicy,
} from './developerSettingsSession.js';
import {
  handleGetDeveloperSettings,
  handleSetAuthContextTab,
  handleSetDeveloperMode,
  handleSetDeveloperSettings,
  handleSetSudoCachePolicy,
} from './developerSettingsHandlers.js';

export { getSessionAuthPolicy, resetSessionAuthPolicy };

const register: IpcRegistrar = (ipcMain, deps) => {
  const { sensitiveAuth } = deps;

  // Maximum safety on every main-process start.
  resetSessionAuthPolicy(sensitiveAuth);

  ipcMain.handle('getDeveloperSettings', async () => handleGetDeveloperSettings(deps));
  ipcMain.handle('setDeveloperMode', async (_event, payload) => handleSetDeveloperMode(deps, payload));
  ipcMain.handle('setSudoCachePolicy', async (_event, payload) => handleSetSudoCachePolicy(deps, payload));
  ipcMain.handle('setAuthContextTab', async (_event, tabId) => handleSetAuthContextTab(deps, tabId));
  ipcMain.handle('setDeveloperSettings', async (_event, partial) => handleSetDeveloperSettings(deps, partial));
};

export default register;

export {
  sessionPolicy,
  DEVELOPER_CAUTION,
  APP_WIDE_CAUTION,
  DEFAULT_SUDO_CACHE_PRESET_ID,
  DEFAULT_SUDO_CACHE_SCOPE,
};
