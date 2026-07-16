export function register(ipcMain, deps) {
  const {
    safetyService,
    asSafetyTransactionPayload,
    asTransactionId,
    asTimedProfilePayload,
    asProfileKey,
    asOptimizationFix,
    asSnapshotId,
    safeIpc,
    ipcError,
  } = deps;

  ipcMain.handle('safetyHeartbeat', () => safeIpc(() => {
    safetyService.heartbeat();
    return { ok: true, at: Date.now() };
  }));

  ipcMain.handle('safetyPreviewFix', (_event, fix) => safeIpc(async () => {
    const f = asOptimizationFix(fix);
    if (!f) return ipcError('Invalid fix');
    return safetyService.previewFix(f);
  }));

  ipcMain.handle('safetyPreviewTransaction', (_event, payload) => safeIpc(async () => {
    const txn = asSafetyTransactionPayload(payload ?? { fixes: payload?.fixes });
    if (!txn) return ipcError('Invalid transaction payload');
    return safetyService.previewTransaction(txn.fixes);
  }));

  ipcMain.handle('safetySimulateProfile', (_event, profileKey) => safeIpc(async () => {
    const key = asProfileKey(profileKey);
    if (!key) return ipcError('Invalid profile key');
    return safetyService.simulateProfile(key);
  }));

  ipcMain.handle('safetyBeginTransaction', (_event, payload) => safeIpc(async () => {
    const txn = asSafetyTransactionPayload(payload);
    if (!txn) return ipcError('Invalid transaction payload');
    return safetyService.beginTransaction(txn);
  }));

  ipcMain.handle('safetyCommitTransaction', (_event, payload) => safeIpc(async () => {
    const id = asTransactionId(payload?.transactionId ?? payload);
    if (!id) return ipcError('Invalid transaction id');
    return safetyService.commitTransaction(id, { userConfirmed: payload?.userConfirmed !== false });
  }));

  ipcMain.handle('safetyAbortTransaction', (_event, payload) => safeIpc(async () => {
    const id = asTransactionId(payload?.transactionId ?? payload);
    if (!id) return ipcError('Invalid transaction id');
    return safetyService.abortTransaction(id);
  }));

  ipcMain.handle('safetyRollbackOneClick', (_event, payload) => safeIpc(async () => {
    const snapshotId = payload?.snapshotId != null ? asSnapshotId(payload.snapshotId) : null;
    if (payload?.snapshotId != null && !snapshotId) return ipcError('Invalid snapshot id');
    return safetyService.rollbackOneClick({
      snapshotId: snapshotId ?? undefined,
      force: Boolean(payload?.force),
    });
  }));

  ipcMain.handle('safetyListRollbackTargets', () => safeIpc(() => safetyService.rollback.listRollbackTargets()));

  ipcMain.handle('safetyApplyTimedProfile', (_event, payload) => safeIpc(async () => {
    const timed = asTimedProfilePayload(payload);
    if (!timed) return ipcError('Invalid timed profile request');
    return safetyService.applyTimedProfile(timed.profileKey, timed.minutes);
  }));

  ipcMain.handle('safetyTimedProfileStatus', () => safeIpc(() => safetyService.getTimedProfileStatus()));

  ipcMain.handle('safetyCancelTimedProfile', () => safeIpc(() => safetyService.cancelTimedProfile()));

  ipcMain.handle('safetyJournalList', (_event, opts) => safeIpc(() => safetyService.journalList(opts ?? {})));

  ipcMain.handle('safetyJournalVerify', () => safeIpc(() => safetyService.journalVerify()));

  ipcMain.handle('safetyListTransactions', (_event, opts) => safeIpc(() => safetyService.listTransactions(opts ?? {})));

  ipcMain.handle('safetyCaptureSnapshot', (_event, label) => safeIpc(async () => {
    const safeLabel = typeof label === 'string' && label.length <= 80 ? label : 'manual';
    return safetyService.captureSnapshot(safeLabel);
  }));
}