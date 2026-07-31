// TUI screen: Linux V4 — Landlock, seccomp, PTP, TLS, fabrics, LSM, eBPF (key: Z)
import { getLinuxV4Snapshot } from '../../shared/linux-v4/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v4/feature-catalog.js';
import { runLinuxSnapshotScreen } from './linux-snapshot-screen.js';

export const showLinuxV4Mixin = {
  async showLinuxV4() {
    await runLinuxSnapshotScreen(this, {
      title: '🛡  Linux V4 Diagnostics',
      subtitle: '110 features: Landlock, seccomp, immutable OS, PTP, TLS, networkd, storage fabrics, LSM, eBPF, app behaviour. (Z)',
      loadingLabel: 'Sampling linux-v4',
      errorLabel: 'Linux V4 unavailable',
      defaultTotal: 110,
      fetchSnapshot: () => getLinuxV4Snapshot(),
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 8,
      rowLimit: 3,
      crossKeys: ['sandbox', 'tls', 'timing', 'storage'],
      includeIdsInRows: true,
      showHealthLevel: true,
    });
  },
};

export default showLinuxV4Mixin;
