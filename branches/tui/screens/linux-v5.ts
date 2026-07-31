// TUI screen: Linux V5 — 240 net-new features (key: 5 via palette; registry defaultKey)
import { getLinuxV5Snapshot } from '../../shared/linux-v5/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v5/feature-catalog.js';
import { runLinuxVScreen } from './linux-v-screen.js';

export const showLinuxV5Mixin = {
  async showLinuxV5() {
    await runLinuxVScreen(this, {
      title: '🧩 Linux V5 Diagnostics',
      subtitle: '240 features · 24 subsystems: LVM, netfs, D-Bus, keyrings, smartcard, Bluetooth, USB, HID, camera, graphics, XDG, gaming, remote, PCIe, RAS, crypto, supply chain, kernel, IPC, firewall, media, FUSE, Android.',
      versionTag: 'v5',
      defaultTotal: 240,
      fetchSnapshot: () => getLinuxV5Snapshot(),
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 10,
      crossKeys: ['storage', 'trust'],
    });
  },
};

export default showLinuxV5Mixin;
