// TUI screen: Linux Deep — 160-feature subsystem diagnostics
import { getLinuxDeepSnapshot } from '../../shared/linux-deep/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-deep/feature-catalog.js';
import { runLinuxSnapshotScreen } from './linux-snapshot-screen.js';

export const showLinuxDeepMixin = {
  async showLinuxDeep() {
    await runLinuxSnapshotScreen(this, {
      title: '🐧 Linux Deep Diagnostics',
      subtitle: '160 cross-subsystem features: scheduling, PAM, SSH, quotas, QoS, NUMA, hardening.',
      loadingLabel: 'Sampling linux-deep',
      errorLabel: 'Linux Deep unavailable',
      defaultTotal: 160,
      fetchSnapshot: () => getLinuxDeepSnapshot(),
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 6,
      rowLimit: 4,
      riskFeatureId: 151,
      explainFeatureId: 160,
      showHealthLevel: false,
    });
  },
};
