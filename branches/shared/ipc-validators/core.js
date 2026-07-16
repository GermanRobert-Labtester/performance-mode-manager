import { sanitizeErrorMessage } from '../safe-path.js';
import { warn as logWarn } from '../log.js';

export function asBlockDevice(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 32) return null;
  if (!/^[a-z0-9]+$/.test(value) || /^(loop|ram|zram|dm-)/.test(value)) return null;
  return value;
}

export function ipcError(error) {
  return { success: false, error: sanitizeErrorMessage(error), warnings: [] };
}

export async function safeIpc(handler) {
  try {
    return await handler();
  } catch (error) {
    logWarn('IPC handler failed:', sanitizeErrorMessage(error));
    return ipcError(error);
  }
}

