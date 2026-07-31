// Post-reboot deferred verification — runs in background after app start.

import { warn as logWarn } from '../log.js';
import type { JsonDb } from '../storage/json-db.js';
import { RealKernelInterface, type KernelInterface } from '../testing/kernel-interface.js';
import DeferredVerificationService, {
  type DeferredVerificationResult,
} from './deferred-verification.js';

export interface StartupDeferredOptions {
  stabiliseSec?: number;
  kernel?: KernelInterface;
  db?: JsonDb;
  notify?: (payload: DeferredVerificationResult) => void;
}

export async function processDeferredVerificationsOnStartup({
  stabiliseSec = 60,
  kernel = new RealKernelInterface(),
  db,
  notify,
}: StartupDeferredOptions = {}): Promise<DeferredVerificationResult[]> {
  if (process.env.PMM_SKIP_DEFERRED === '1') return [];
  const service = new DeferredVerificationService({ kernel, stabiliseSec, db });
  return service.processPending({
    notify: (payload) => {
      if (notify) notify(payload);
      else if (payload.regression) {
        logWarn(`Deferred verification failed for ${payload.actionId}`);
      }
    },
  });
}

export function scheduleDeferredVerificationsOnStartup(options: StartupDeferredOptions = {}): void {
  processDeferredVerificationsOnStartup(options).catch((error) => {
    logWarn(
      'Deferred verification startup failed:',
      error instanceof Error ? error.message : error,
    );
  });
}

export default { processDeferredVerificationsOnStartup, scheduleDeferredVerificationsOnStartup };
