import { sanitizeErrorMessage } from '../safe-path.js';
import { warn as logWarn } from '../log.js';

export { asBlockDevice } from '../ipc-contracts/intelligence-fix.js';

export interface IpcFailure {
  success: false;
  error: string;
  warnings: [];
}

export function ipcError(error: unknown): IpcFailure {
  return { success: false, error: sanitizeErrorMessage(error), warnings: [] };
}

export async function safeIpc<T>(handler: () => T | Promise<T>): Promise<T | IpcFailure> {
  try {
    return await handler();
  } catch (error) {
    logWarn('IPC handler failed:', sanitizeErrorMessage(error));
    return ipcError(error);
  }
}
