// Linux-v6 diagnostics orchestrator — 200 desktop/peripheral features across 20 subsystems
// (USB, Thunderbolt/USB4, Bluetooth, libinput, tablets, webcam, sensors, udev, removable media,
// logind/seats, XDG portals, clipboard, MIME, notifications, a11y, tokens/FIDO2, secrets,
// game controllers, desktop search, kiosk/classroom).

import {
  countImplemented, LINUX_V6_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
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
import { collectCrossSubsystemV6Intelligence, explainV6Query } from './cross-subsystem-v6-intelligence.js';

export {
  countImplemented, LINUX_V6_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './cross-subsystem-v6-intelligence.js';

const MODULE_COLLECTORS = Object.freeze([
  { moduleKey: 'usb-mgmt', collect: collectUsbMgmtIntelligence },
  { moduleKey: 'thunderbolt-usb4', collect: collectThunderboltIntelligence },
  { moduleKey: 'bluetooth-desktop', collect: collectBluetoothDesktopIntelligence },
  { moduleKey: 'libinput-input', collect: collectLibinputIntelligence },
  { moduleKey: 'tablets', collect: collectTabletIntelligence },
  { moduleKey: 'webcam', collect: collectWebcamIntelligence },
  { moduleKey: 'sensors-env', collect: collectSensorsEnvIntelligence },
  { moduleKey: 'udev-rules', collect: collectUdevRulesIntelligence },
  { moduleKey: 'media-automount', collect: collectMediaAutomountIntelligence },
  { moduleKey: 'logind-seats', collect: collectLogindSeatsIntelligence },
  { moduleKey: 'xdg-portals', collect: collectXdgPortalsIntelligence },
  { moduleKey: 'clipboard', collect: collectClipboardIntelligence },
  { moduleKey: 'mime-defaults', collect: collectMimeDefaultsIntelligence },
  { moduleKey: 'notifications', collect: collectNotificationsIntelligence },
  { moduleKey: 'a11y-desktop', collect: collectA11yDesktopIntelligence },
  { moduleKey: 'tokens-fido', collect: collectTokensFidoIntelligence },
  { moduleKey: 'secret-services', collect: collectSecretServicesIntelligence },
  { moduleKey: 'game-controllers', collect: collectGameControllersIntelligence },
  { moduleKey: 'desktop-search', collect: collectDesktopSearchIntelligence },
  { moduleKey: 'kiosk-classroom', collect: collectKioskClassroomIntelligence },
]);

export class LinuxV6Service {
  async getSnapshot(options = {}) {
    const timestamp = Date.now();
    const moduleResults = await Promise.all(
      MODULE_COLLECTORS.map(async ({ moduleKey, collect }) => {
        try {
          const result = await collect(options);
          return { moduleKey, available: Boolean(result?.available), features: result?.features ?? {} };
        } catch (error) {
          return {
            moduleKey,
            available: false,
            features: {},
            error: error?.message ? String(error.message).slice(0, 240) : 'collector failed',
          };
        }
      }),
    );

    const features = {};
    for (const mod of moduleResults) Object.assign(features, mod.features ?? {});

    for (const meta of LINUX_V6_FEATURES) {
      if (!features[meta.id]) {
        features[meta.id] = {
          status: 'unavailable',
          data: { moduleKey: meta.moduleKey, collector: meta.collector },
          narrative: `${meta.title} collector did not emit a result`,
          recommendations: [],
        };
      }
    }

    const cross = await collectCrossSubsystemV6Intelligence({
      snapshots: moduleResults,
      query: options.query,
    });

    const catalog = countImplemented();
    return {
      timestamp,
      available: moduleResults.some(m => m.available) || cross.available,
      catalog,
      featureMeta: LINUX_V6_FEATURES.map(f => ({
        id: f.id,
        subsystem: f.subsystem,
        title: f.title,
        complexity: f.complexity,
      })),
      featureCount: Object.keys(features).length,
      modules: moduleResults.map(m => ({
        moduleKey: m.moduleKey,
        available: m.available,
        featureIds: Object.keys(m.features ?? {}).map(Number.parseInt),
        error: m.error,
      })),
      features,
      crossSubsystem: cross,
    };
  }

  async explain(query) {
    const snap = await this.getSnapshot({ query });
    return explainV6Query(query, snap.features ?? {});
  }
}

export async function getLinuxV6Snapshot(options) {
  return new LinuxV6Service().getSnapshot(options);
}

export function createLinuxV6Service(options) {
  return new LinuxV6Service(options);
}

export default LinuxV6Service;
