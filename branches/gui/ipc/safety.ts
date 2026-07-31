import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';

type Deps = MainProcessDependencies;

function handlePreviewFix(deps: Deps, fix: unknown) {
  const { safetyService, asOptimizationFix, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const f = asOptimizationFix(fix);
    if (!f) return ipcError('Invalid fix');
    return safetyService.previewFix(f);
  });
}

function handlePreviewTransaction(deps: Deps, payload: { fixes?: unknown } | null | undefined) {
  const { safetyService, asSafetyTransactionPayload, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const source = payload && typeof payload === 'object' ? payload : { fixes: undefined };
    const txn = asSafetyTransactionPayload(source);
    if (!txn) return ipcError('Invalid transaction payload');
    const fixes = Array.isArray(txn.fixes) ? txn.fixes : null;
    if (!fixes) return ipcError('Invalid transaction payload');
    return safetyService.previewTransaction(fixes);
  });
}

function handleSimulateProfile(deps: Deps, profileKey: unknown) {
  const { safetyService, asProfileKey, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const key = asProfileKey(profileKey);
    if (!key) return ipcError('Invalid profile key');
    return safetyService.simulateProfile(key);
  });
}

function handleBeginTransaction(deps: Deps, payload: unknown) {
  const { safetyService, asSafetyTransactionPayload, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const txn = asSafetyTransactionPayload(payload);
    if (!txn) return ipcError('Invalid transaction payload');
    return safetyService.beginTransaction(txn);
  });
}

function handleCommitTransaction(deps: Deps, payload: { transactionId?: unknown; userConfirmed?: unknown } | unknown) {
  const { safetyService, asTransactionId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const row = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const id = asTransactionId(row.transactionId ?? payload);
    if (!id) return ipcError('Invalid transaction id');
    return safetyService.commitTransaction(id, { userConfirmed: row.userConfirmed !== false });
  });
}

function handleAbortTransaction(deps: Deps, payload: { transactionId?: unknown } | unknown) {
  const { safetyService, asTransactionId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const row = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const id = asTransactionId(row.transactionId ?? payload);
    if (!id) return ipcError('Invalid transaction id');
    return safetyService.abortTransaction(id);
  });
}

function handleRollbackOneClick(
  deps: Deps,
  payload: { snapshotId?: unknown; force?: unknown } | null | undefined,
) {
  const { safetyService, asSnapshotId, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const snapshotId = payload?.snapshotId != null ? asSnapshotId(payload.snapshotId) : null;
    if (payload?.snapshotId != null && !snapshotId) return ipcError('Invalid snapshot id');
    return safetyService.rollbackOneClick({
      snapshotId: snapshotId ?? undefined,
      force: Boolean(payload?.force),
    });
  });
}

function handleApplyTimedProfile(deps: Deps, payload: unknown) {
  const { safetyService, asTimedProfilePayload, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const timed = asTimedProfilePayload(payload);
    if (!timed) return ipcError('Invalid timed profile request');
    return safetyService.applyTimedProfile(timed.profileKey, timed.minutes);
  });
}

function handleCaptureSnapshot(deps: Deps, label: unknown) {
  const { safetyService, safeIpc } = deps;
  return safeIpc(async () => {
    const safeLabel = typeof label === 'string' && label.length <= 80 ? label : 'manual';
    return safetyService.captureSnapshot(safeLabel);
  });
}

export const register: IpcRegistrar = (ipcMain, deps) => {
  const { safetyService, safeIpc } = deps;

  ipcMain.handle('safetyHeartbeat', () => safeIpc(() => {
    safetyService.heartbeat();
    return { ok: true, at: Date.now() };
  }));
  ipcMain.handle('safetyPreviewFix', (_event, fix) => handlePreviewFix(deps, fix));
  ipcMain.handle('safetyPreviewTransaction', (_event, payload) => handlePreviewTransaction(deps, payload));
  ipcMain.handle('safetySimulateProfile', (_event, profileKey) => handleSimulateProfile(deps, profileKey));
  ipcMain.handle('safetyBeginTransaction', (_event, payload) => handleBeginTransaction(deps, payload));
  ipcMain.handle('safetyCommitTransaction', (_event, payload) => handleCommitTransaction(deps, payload));
  ipcMain.handle('safetyAbortTransaction', (_event, payload) => handleAbortTransaction(deps, payload));
  ipcMain.handle('safetyRollbackOneClick', (_event, payload) => handleRollbackOneClick(deps, payload));
  ipcMain.handle('safetyListRollbackTargets', () =>
    safeIpc(() => safetyService.rollback.listRollbackTargets()));
  ipcMain.handle('safetyApplyTimedProfile', (_event, payload) => handleApplyTimedProfile(deps, payload));
  ipcMain.handle('safetyTimedProfileStatus', () => safeIpc(() => safetyService.getTimedProfileStatus()));
  ipcMain.handle('safetyCancelTimedProfile', () => safeIpc(() => safetyService.cancelTimedProfile()));
  ipcMain.handle('safetyJournalList', (_event, opts) =>
    safeIpc(() => safetyService.journalList(opts ?? {})));
  ipcMain.handle('safetyJournalVerify', () => safeIpc(() => safetyService.journalVerify()));
  ipcMain.handle('safetyListTransactions', (_event, opts) =>
    safeIpc(() => safetyService.listTransactions(opts ?? {})));
  ipcMain.handle('safetyCaptureSnapshot', (_event, label) => handleCaptureSnapshot(deps, label));
};
