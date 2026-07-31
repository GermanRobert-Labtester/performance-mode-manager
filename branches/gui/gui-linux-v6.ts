import {
  LinuxCatalogView,
  type LinuxCatalogDependencies,
} from './gui-linux-catalog-view.js';

const CONFIG = {
  name: 'Linux V6',
  contentId: 'linux-v6-content',
  selectorPrefix: 'lv6',
  translationPrefix: 'linuxV6',
  subsystemOrder: [
    'usb-mgmt', 'thunderbolt-usb4', 'bluetooth-desktop', 'libinput-input', 'tablets',
    'webcam', 'sensors-env', 'udev-rules', 'media-automount', 'logind-seats',
    'xdg-portals', 'clipboard', 'mime-defaults', 'notifications', 'a11y-desktop',
    'tokens-fido', 'secret-services', 'game-controllers', 'desktop-search', 'kiosk-classroom',
  ],
  subsystemLabels: {
    'usb-mgmt': 'USB Device Management', 'thunderbolt-usb4': 'Thunderbolt and USB4',
    'bluetooth-desktop': 'Bluetooth', 'libinput-input': 'Input Devices and libinput',
    tablets: 'Graphics Tablets', webcam: 'Webcam and Video',
    'sensors-env': 'Sensors and Environment', 'udev-rules': 'Udev and Device Rules',
    'media-automount': 'Removable Media', 'logind-seats': 'Sessions, Seats, logind',
    'xdg-portals': 'XDG Portals', clipboard: 'Clipboard',
    'mime-defaults': 'MIME and Defaults', notifications: 'Notifications',
    'a11y-desktop': 'Accessibility', 'tokens-fido': 'Smart Cards and FIDO2',
    'secret-services': 'Secret Services', 'game-controllers': 'Gaming and Controllers',
    'desktop-search': 'Desktop Search', 'kiosk-classroom': 'Kiosk and Classroom',
  },
  synthesisLabels: { peripherals: 'Peripheral posture', desktop: 'Desktop posture' },
  totalFeatures: 200,
  visiblePerSubsystem: 8,
} as const;

interface LinuxV6Options {
  readonly getLinuxV6Snapshot: LinuxCatalogDependencies['getSnapshot'];
  readonly explainLinuxV6: LinuxCatalogDependencies['explain'];
  readonly notify?: LinuxCatalogDependencies['notify'];
}

export class LinuxV6View extends LinuxCatalogView {
  constructor({ getLinuxV6Snapshot, explainLinuxV6, notify }: LinuxV6Options) {
    super(CONFIG, { getSnapshot: getLinuxV6Snapshot, explain: explainLinuxV6, notify });
  }
}

export default LinuxV6View;
