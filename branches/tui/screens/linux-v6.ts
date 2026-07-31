// TUI screen: Linux V6 — 200 desktop/peripheral features (registry defaultKey)
import { getLinuxV6Snapshot } from '../../shared/linux-v6/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v6/feature-catalog.js';
import { runLinuxVScreen } from './linux-v-screen.js';

export const showLinuxV6Mixin = {
  async showLinuxV6() {
    await runLinuxVScreen(this, {
      title: '🧩 Linux V6 Desktop Peripherals',
      subtitle: '200 features · 20 subsystems: USB, Thunderbolt/USB4, Bluetooth, libinput, tablets, webcam, sensors, udev, media, logind, portals, clipboard, MIME, notifications, a11y, FIDO2, secrets, controllers, search, kiosk.',
      versionTag: 'v6',
      defaultTotal: 200,
      fetchSnapshot: () => getLinuxV6Snapshot(),
      subsystems: SUBSYSTEMS,
      listBySubsystem,
      subsystemLimit: 12,
      crossKeys: ['peripherals', 'desktop'],
    });
  },
};

export default showLinuxV6Mixin;
