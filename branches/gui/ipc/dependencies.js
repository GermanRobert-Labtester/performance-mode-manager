export function register(ipcMain, deps) {
  const { dependencyService, asDependencyId, safeIpc, ipcError } = deps;

  // The whole catalogue in one call. 51 separate checkDependency round-trips
  // would be 51 IPC hops and 51 forks of `which`; checkAll pools the probes.
  ipcMain.handle('checkAllDependencies', () => safeIpc(async () => ({
    manager: await dependencyService.detectPackageManager(),
    entries: await dependencyService.checkAll()
  })));

  ipcMain.handle('checkDependency', (_event, id) => safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return { installed: false, supported: false };
    return dependencyService.checkDependency(valid);
  }));

  ipcMain.handle('installDependency', (_event, id) => safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.installDependency(valid);
  }));

  ipcMain.handle('reinstallDependency', (_event, id) => safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.reinstallDependency(valid);
  }));

  ipcMain.handle('removeDependency', (_event, id) => safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.removeDependency(valid);
  }));
}
