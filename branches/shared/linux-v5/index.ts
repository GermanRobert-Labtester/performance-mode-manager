// Linux-v5 diagnostics orchestrator — 240 net-new features across 24 subsystems
// (LVM, netfs, D-Bus/polkit, keyrings, smartcard, Bluetooth, USB, HID, camera,
// graphics, desktop XDG, fonts/a11y, gaming, remote desktop, PCIe/CXL, RAS,
// crypto, supply chain, kernel lifecycle, process IPC, firewall, removable media,
// FUSE/mounts, Android/mobile).

import {
  countImplemented, LINUX_V5_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
import { collectLvmDmIntelligence } from './lvm-dm-intelligence.js';
import { collectNetfsIntelligence } from './netfs-intelligence.js';
import { collectDbusPolkitIntelligence } from './dbus-polkit-intelligence.js';
import { collectKeyringsIntelligence } from './keyrings-intelligence.js';
import { collectSmartcardIntelligence } from './smartcard-intelligence.js';
import { collectBluetoothIntelligence } from './bluetooth-intelligence.js';
import { collectUsbIntelligence } from './usb-intelligence.js';
import { collectHidInputIntelligence } from './hid-input-intelligence.js';
import { collectCameraV4l2Intelligence } from './camera-v4l2-intelligence.js';
import { collectGraphicsIntelligence } from './graphics-intelligence.js';
import { collectDesktopXdgIntelligence } from './desktop-xdg-intelligence.js';
import { collectFontsA11yIntelligence } from './fonts-a11y-intelligence.js';
import { collectGamingIntelligence } from './gaming-intelligence.js';
import { collectRemoteDesktopIntelligence } from './remote-desktop-intelligence.js';
import { collectPcieCxlIntelligence } from './pcie-cxl-intelligence.js';
import { collectRasEdacIntelligence } from './ras-edac-intelligence.js';
import { collectCryptoPolicyIntelligence } from './crypto-policy-intelligence.js';
import { collectSupplyChainIntelligence } from './supply-chain-intelligence.js';
import { collectKernelLifecycleIntelligence } from './kernel-lifecycle-intelligence.js';
import { collectProcessIpcIntelligence } from './process-ipc-intelligence.js';
import { collectFirewallOverlayIntelligence } from './firewall-overlay-intelligence.js';
import { collectRemovableMediaIntelligence } from './removable-media-intelligence.js';
import { collectFsFuseIntelligence } from './fs-fuse-intelligence.js';
import { collectAndroidMobileIntelligence } from './android-mobile-intelligence.js';
import { collectCrossSubsystemV5Intelligence, explainV5Query } from './cross-subsystem-v5-intelligence.js';
import type { ModuleCollector } from '../linux-deep/orchestrator-common.js';
import { createVersionedLinuxService } from '../linux-deep/versioned-service.js';

export {
  countImplemented, LINUX_V5_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './cross-subsystem-v5-intelligence.js';

interface V5Options {
  readonly query?: string;
}

const MODULE_COLLECTORS: readonly ModuleCollector<V5Options>[] = Object.freeze([
  { moduleKey: 'lvm-dm', collect: collectLvmDmIntelligence },
  { moduleKey: 'netfs', collect: collectNetfsIntelligence },
  { moduleKey: 'dbus-polkit', collect: collectDbusPolkitIntelligence },
  { moduleKey: 'keyrings', collect: collectKeyringsIntelligence },
  { moduleKey: 'smartcard', collect: collectSmartcardIntelligence },
  { moduleKey: 'bluetooth', collect: collectBluetoothIntelligence },
  { moduleKey: 'usb', collect: collectUsbIntelligence },
  { moduleKey: 'hid-input', collect: collectHidInputIntelligence },
  { moduleKey: 'camera-v4l2', collect: collectCameraV4l2Intelligence },
  { moduleKey: 'graphics', collect: collectGraphicsIntelligence },
  { moduleKey: 'desktop-xdg', collect: collectDesktopXdgIntelligence },
  { moduleKey: 'fonts-a11y', collect: collectFontsA11yIntelligence },
  { moduleKey: 'gaming', collect: collectGamingIntelligence },
  { moduleKey: 'remote-desktop', collect: collectRemoteDesktopIntelligence },
  { moduleKey: 'pcie-cxl', collect: collectPcieCxlIntelligence },
  { moduleKey: 'ras-edac', collect: collectRasEdacIntelligence },
  { moduleKey: 'crypto-policy', collect: collectCryptoPolicyIntelligence },
  { moduleKey: 'supply-chain', collect: collectSupplyChainIntelligence },
  { moduleKey: 'kernel-lifecycle', collect: collectKernelLifecycleIntelligence },
  { moduleKey: 'process-ipc', collect: collectProcessIpcIntelligence },
  { moduleKey: 'firewall-overlay', collect: collectFirewallOverlayIntelligence },
  { moduleKey: 'removable-media', collect: collectRemovableMediaIntelligence },
  { moduleKey: 'fs-fuse', collect: collectFsFuseIntelligence },
  { moduleKey: 'android-mobile', collect: collectAndroidMobileIntelligence },
]);

const v5 = createVersionedLinuxService<V5Options>({
  collectors: MODULE_COLLECTORS,
  features: LINUX_V5_FEATURES,
  countImplemented,
  collectCross: collectCrossSubsystemV5Intelligence,
  explainQuery: explainV5Query,
});

/** V5 multi-subsystem intelligence snapshot service. */
export class LinuxV5Service extends v5.Service {}

export const getLinuxV5Snapshot = (options: V5Options = {}) => v5.getSnapshot(options);

export const createLinuxV5Service = (_options?: V5Options): LinuxV5Service => v5.createService();

export default LinuxV5Service;
