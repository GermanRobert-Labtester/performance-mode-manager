// Desktop notification preferences crossing from the renderer.
//
// The in-app notification manager owns the "do not disturb" preference — it
// lives in the renderer's localStorage, which main cannot read. Rather than
// give main a second toggle that could disagree with the first, the renderer
// tells main when the one preference changes.

export function register(ipcMain, deps) {
  const { setDoNotDisturb, safeIpc, ipcError } = deps;

  ipcMain.handle('setDoNotDisturb', (_event, enabled) => safeIpc(async () => {
    if (typeof enabled !== 'boolean') return ipcError('Do not disturb must be a boolean');
    setDoNotDisturb(enabled);
    return { success: true, doNotDisturb: enabled };
  }));
}

export default register;
