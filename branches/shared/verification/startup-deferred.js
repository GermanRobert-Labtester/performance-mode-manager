// Post-reboot deferred verification — runs in background after app start.

import { warn as logWarn } from '../log.js';
import DeferredVerificationService from './deferred-verification.js';
import { RealKernelInterface } from '../testing/kernel-interface.js';

export async function processDeferredVerificationsOnStartup({
  stabiliseSec = 60,
  kernel = new RealKernelInterface(),
  db,
  notify,
} = {}) {
  if (process.env.PMM_SKIP_DEFERRED === '1') return [];
  const svc = new DeferredVerificationService({ kernel, stabiliseSec, db });
  return svc.processPending({
    notify: payload => {
      if (notify) notify(payload);
      else if (payload.regression) {
        logWarn(`Deferred verification failed for ${payload.actionId}`);
      }
    },
  });
}

export function scheduleDeferredVerificationsOnStartup(opts = {}) {
  processDeferredVerificationsOnStartup(opts).catch(err => {
    logWarn('Deferred verification startup failed:', err?.message ?? err);
  });
}

export default { processDeferredVerificationsOnStartup, scheduleDeferredVerificationsOnStartup };