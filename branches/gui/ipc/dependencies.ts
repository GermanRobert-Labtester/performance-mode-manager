import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handleCheckAll(deps: Deps) {
  const { dependencyService, safeIpc } = deps;
  // The whole catalogue in one call. 51 separate checkDependency round-trips
  // would be 51 IPC hops and 51 forks of `which`; checkAll pools the probes.
  return safeIpc(async () => ({
    manager: await dependencyService.detectPackageManager(),
    entries: await dependencyService.checkAll(),
  }));
}

function handleCheckDependency(deps: Deps, id: unknown) {
  const { dependencyService, asDependencyId, safeIpc } = deps;
  return safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return { installed: false, supported: false };
    return dependencyService.checkDependency(valid);
  });
}

function handleInstallDependency(deps: Deps, id: unknown) {
  const { dependencyService, asDependencyId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.installDependency(valid);
  });
}

function handleReinstallDependency(deps: Deps, id: unknown) {
  const { dependencyService, asDependencyId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.reinstallDependency(valid);
  });
}

function handleRemoveDependency(deps: Deps, id: unknown) {
  const { dependencyService, asDependencyId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asDependencyId(id);
    if (!valid) return ipcError('Unknown dependency');
    return dependencyService.removeDependency(valid);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  ipcMain.handle('checkAllDependencies', () => handleCheckAll(deps));
  ipcMain.handle('checkDependency', (_event, id) => handleCheckDependency(deps, id));
  ipcMain.handle('installDependency', (_event, id) => handleInstallDependency(deps, id));
  ipcMain.handle('reinstallDependency', (_event, id) => handleReinstallDependency(deps, id));
  ipcMain.handle('removeDependency', (_event, id) => handleRemoveDependency(deps, id));
};
