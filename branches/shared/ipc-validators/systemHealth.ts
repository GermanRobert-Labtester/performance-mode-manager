// Privileged IPC and the sandboxed renderer consume the same pure validators.
export {
  asCoredumpConfPatch,
  asDnsDotProvider,
  asJournalMaxUse,
  asJournalVacuumSize,
  asMotdScript,
  asPackageCacheCategory,
  asUsbDeviceId,
  asUsbSysfsPath,
} from '../ipc-contracts/system-health.js';
