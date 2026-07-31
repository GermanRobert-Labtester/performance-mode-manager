// TUI screen: Linux V3 — 204-feature architecture, containers, DNS, cross-subsystem synthesis
import { getLinuxV3Snapshot } from '../../shared/linux-v3/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v3/feature-catalog.js';
import { runLinuxSnapshotScreen } from './linux-snapshot-screen.js';

export const showLinuxV3Mixin = {
  async showLinuxV3() {
    await runLinuxSnapshotScreen(this, {
      title: '🐧 Linux V3 Diagnostics',
      subtitle: '204 features: architecture, containers, DNS, kernel modules, power, encryption, cross-subsystem.',
      loadingLabel: 'Sampling linux-v3',
      errorLabel: 'Linux V3 unavailable',
      defaultTotal: 204,
      fetchSnapshot: () => getLinuxV3Snapshot() as unknown as Promise<import('./linux-snapshot-screen.js').SnapshotShape>,
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 8,
      rowLimit: 3,
      trendFeatureId: 204,
      showHealthLevel: false,
    });
  },
};
