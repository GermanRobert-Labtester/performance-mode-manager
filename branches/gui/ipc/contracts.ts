import type { IpcMain } from 'electron';
import type { MainProcessDependencies } from '../main.js';

/**
 * One registration contract for every main-process IPC feature module.
 *
 * Keeping the dependency type derived from the composition root means a
 * registrar cannot silently request a service that main does not provide.
 * The import is type-only, so it does not add a runtime main ↔ registrar
 * cycle or change handler registration order.
 */
export type IpcRegistrar = (
  ipcMain: Pick<IpcMain, 'handle'>,
  deps: MainProcessDependencies,
) => void;

export type SensitiveAuth = MainProcessDependencies['sensitiveAuth'];
export type AuthenticatedOperation = (auth: SensitiveAuth) => unknown | Promise<unknown>;
