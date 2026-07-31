import {
  LinuxCatalogView,
  type LinuxCatalogDependencies,
} from './gui-linux-catalog-view.js';

const CONFIG = {
  name: 'Linux V5',
  contentId: 'linux-v5-content',
  selectorPrefix: 'lv5',
  translationPrefix: 'linuxV5',
  subsystemOrder: [
    'lvm-dm', 'netfs', 'dbus-polkit', 'keyrings', 'smartcard', 'bluetooth', 'usb',
    'hid-input', 'camera-v4l2', 'graphics', 'desktop-xdg', 'fonts-a11y', 'gaming',
    'remote-desktop', 'pcie-cxl', 'ras-edac', 'crypto-policy', 'supply-chain',
    'kernel-lifecycle', 'process-ipc', 'firewall-overlay', 'removable-media',
    'fs-fuse', 'android-mobile',
  ],
  subsystemLabels: {
    'lvm-dm': 'LVM & Device-Mapper', netfs: 'Network Filesystems',
    'dbus-polkit': 'D-Bus & Polkit', keyrings: 'Kernel Keyrings',
    smartcard: 'Smart Cards & FIDO2', bluetooth: 'Bluetooth & BLE',
    usb: 'USB Topology & Type-C', 'hid-input': 'HID Input & Controllers',
    'camera-v4l2': 'Camera & V4L2', graphics: 'Graphics & Video Acceleration',
    'desktop-xdg': 'Desktop XDG & Portals', 'fonts-a11y': 'Fonts, Color & A11y',
    gaming: 'Gaming, Wine & Proton', 'remote-desktop': 'Remote Desktop',
    'pcie-cxl': 'PCIe, IOMMU & CXL', 'ras-edac': 'Hardware RAS & EDAC',
    'crypto-policy': 'Crypto Policy', 'supply-chain': 'Software Supply Chain',
    'kernel-lifecycle': 'Kernel Lifecycle', 'process-ipc': 'Process Resources & IPC',
    'firewall-overlay': 'Firewall, NAT & Overlay', 'removable-media': 'Removable Media',
    'fs-fuse': 'Filesystem & FUSE', 'android-mobile': 'Android & Mobile',
  },
  synthesisLabels: { storage: 'Storage posture', trust: 'Trust posture' },
  totalFeatures: 240,
  visiblePerSubsystem: 8,
} as const;

interface LinuxV5Options {
  readonly getLinuxV5Snapshot: LinuxCatalogDependencies['getSnapshot'];
  readonly explainLinuxV5: LinuxCatalogDependencies['explain'];
  readonly notify?: LinuxCatalogDependencies['notify'];
}

export class LinuxV5View extends LinuxCatalogView {
  constructor({ getLinuxV5Snapshot, explainLinuxV5, notify }: LinuxV5Options) {
    super(CONFIG, { getSnapshot: getLinuxV5Snapshot, explain: explainLinuxV5, notify });
  }
}

export default LinuxV5View;
