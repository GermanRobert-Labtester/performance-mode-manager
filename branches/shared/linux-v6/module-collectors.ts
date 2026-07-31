// Module collector registry for linux-v6 (desktop/peripheral).
import {
  createModuleCollectorsFromRecord,
  type ServiceOptions,
} from '../linux-deep/module-collectors-factory.js';
import { collectUsbMgmtIntelligence } from './usb-mgmt-intelligence.js';
import { collectThunderboltIntelligence } from './thunderbolt-intelligence.js';
import { collectBluetoothDesktopIntelligence } from './bluetooth-desktop-intelligence.js';
import { collectLibinputIntelligence } from './libinput-intelligence.js';
import { collectTabletIntelligence } from './tablet-intelligence.js';
import { collectWebcamIntelligence } from './webcam-intelligence.js';
import { collectSensorsEnvIntelligence } from './sensors-env-intelligence.js';
import { collectUdevRulesIntelligence } from './udev-rules-intelligence.js';
import { collectMediaAutomountIntelligence } from './media-automount-intelligence.js';
import { collectLogindSeatsIntelligence } from './logind-seats-intelligence.js';
import { collectXdgPortalsIntelligence } from './xdg-portals-intelligence.js';
import { collectClipboardIntelligence } from './clipboard-intelligence.js';
import { collectMimeDefaultsIntelligence } from './mime-defaults-intelligence.js';
import { collectNotificationsIntelligence } from './notifications-intelligence.js';
import { collectA11yDesktopIntelligence } from './a11y-desktop-intelligence.js';
import { collectTokensFidoIntelligence } from './tokens-fido-intelligence.js';
import { collectSecretServicesIntelligence } from './secret-services-intelligence.js';
import { collectGameControllersIntelligence } from './game-controllers-intelligence.js';
import { collectDesktopSearchIntelligence } from './desktop-search-intelligence.js';
import { collectKioskClassroomIntelligence } from './kiosk-classroom-intelligence.js';

export type { ServiceOptions };

/** Frozen desktop/peripheral module collectors for the V6 orchestrator. */
export const MODULE_COLLECTORS = createModuleCollectorsFromRecord({
  'usb-mgmt': collectUsbMgmtIntelligence,
  'thunderbolt-usb4': collectThunderboltIntelligence,
  'bluetooth-desktop': collectBluetoothDesktopIntelligence,
  'libinput-input': collectLibinputIntelligence,
  tablets: collectTabletIntelligence,
  webcam: collectWebcamIntelligence,
  'sensors-env': collectSensorsEnvIntelligence,
  'udev-rules': collectUdevRulesIntelligence,
  'media-automount': collectMediaAutomountIntelligence,
  'logind-seats': collectLogindSeatsIntelligence,
  'xdg-portals': collectXdgPortalsIntelligence,
  clipboard: collectClipboardIntelligence,
  'mime-defaults': collectMimeDefaultsIntelligence,
  notifications: collectNotificationsIntelligence,
  'a11y-desktop': collectA11yDesktopIntelligence,
  'tokens-fido': collectTokensFidoIntelligence,
  'secret-services': collectSecretServicesIntelligence,
  'game-controllers': collectGameControllersIntelligence,
  'desktop-search': collectDesktopSearchIntelligence,
  'kiosk-classroom': collectKioskClassroomIntelligence,
});
