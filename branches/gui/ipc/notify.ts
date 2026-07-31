// Desktop notification preferences crossing from the renderer.
//
// The in-app notification manager owns the "do not disturb" preference — it
// lives in the renderer's localStorage, which main cannot read. Rather than
// give main a second toggle that could disagree with the first, the renderer
// tells main when the one preference changes.

import { asDoNotDisturb } from '../../shared/ipc-validators/notify.js';
import type { IpcRegistrar } from './contracts.js';

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { setDoNotDisturb, safeIpc, ipcError } = deps;

  ipcMain.handle('setDoNotDisturb', (_event, enabled) => safeIpc(async () => {
    const safe = asDoNotDisturb(enabled);
    if (safe == null) return ipcError('Do not disturb must be a boolean');
    setDoNotDisturb(safe);
    return { success: true, doNotDisturb: safe };
  }));
};

export default register;
