// TUI screen: Linux V7 — 200 developer-tools features (registry defaultKey: D)
import { getLinuxV7Snapshot } from '../../shared/linux-v7/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v7/feature-catalog.js';
import { runLinuxVScreen } from './linux-v-screen.js';

export const showLinuxV7Mixin = {
  async showLinuxV7() {
    await runLinuxVScreen(this, {
      title: '🧩 Linux V7 Developer Tools',
      subtitle: '200 features · 20 subsystems: process/syscall, perf, eBPF, ftrace, systemd, journal, debuggers, memory, cgroups, namespaces, security, sandbox, net, storage, LVM/crypto, fs, boot, hardware, containers.',
      versionTag: 'v7',
      defaultTotal: 200,
      fetchSnapshot: () => getLinuxV7Snapshot(),
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 12,
      crossKeys: ['tracing', 'sandbox'],
    });
  },
};

export default showLinuxV7Mixin;
