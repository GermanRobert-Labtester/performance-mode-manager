import assert from 'node:assert/strict';
import test from 'node:test';
import { LINUX_V6_FEATURES, SUBSYSTEMS } from '../branches/shared/linux-v6/feature-catalog.js';
import type { LinuxV6Subsystem } from '../branches/shared/linux-v6/feature-catalog.js';
import { collectUsbMgmtIntelligence } from '../branches/shared/linux-v6/usb-mgmt-intelligence.js';
import { collectThunderboltIntelligence } from '../branches/shared/linux-v6/thunderbolt-intelligence.js';
import { collectBluetoothDesktopIntelligence } from '../branches/shared/linux-v6/bluetooth-desktop-intelligence.js';
import { collectLibinputIntelligence } from '../branches/shared/linux-v6/libinput-intelligence.js';
import { collectTabletIntelligence } from '../branches/shared/linux-v6/tablet-intelligence.js';
import { collectWebcamIntelligence } from '../branches/shared/linux-v6/webcam-intelligence.js';
import { collectSensorsEnvIntelligence } from '../branches/shared/linux-v6/sensors-env-intelligence.js';
import { collectUdevRulesIntelligence } from '../branches/shared/linux-v6/udev-rules-intelligence.js';
import { collectMediaAutomountIntelligence } from '../branches/shared/linux-v6/media-automount-intelligence.js';
import { collectLogindSeatsIntelligence } from '../branches/shared/linux-v6/logind-seats-intelligence.js';
import { collectXdgPortalsIntelligence } from '../branches/shared/linux-v6/xdg-portals-intelligence.js';
import { collectClipboardIntelligence } from '../branches/shared/linux-v6/clipboard-intelligence.js';
import { collectMimeDefaultsIntelligence } from '../branches/shared/linux-v6/mime-defaults-intelligence.js';
import { collectNotificationsIntelligence } from '../branches/shared/linux-v6/notifications-intelligence.js';
import { collectA11yDesktopIntelligence } from '../branches/shared/linux-v6/a11y-desktop-intelligence.js';
import { collectTokensFidoIntelligence } from '../branches/shared/linux-v6/tokens-fido-intelligence.js';
import { collectSecretServicesIntelligence } from '../branches/shared/linux-v6/secret-services-intelligence.js';
import { collectGameControllersIntelligence } from '../branches/shared/linux-v6/game-controllers-intelligence.js';
import { collectDesktopSearchIntelligence } from '../branches/shared/linux-v6/desktop-search-intelligence.js';
import { collectKioskClassroomIntelligence } from '../branches/shared/linux-v6/kiosk-classroom-intelligence.js';

const COLLECTORS: ReadonlyArray<readonly [LinuxV6Subsystem, number, number, () => Promise<{
  readonly available: boolean;
  readonly features: Record<number, {
    readonly status: string;
    readonly data: unknown;
    readonly narrative: string;
    readonly recommendations: readonly string[];
  }>;
}>]> = [
  ['usb-mgmt', 1, 10, collectUsbMgmtIntelligence],
  ['thunderbolt-usb4', 11, 20, collectThunderboltIntelligence],
  ['bluetooth-desktop', 21, 30, collectBluetoothDesktopIntelligence],
  ['libinput-input', 31, 40, collectLibinputIntelligence],
  ['tablets', 41, 50, collectTabletIntelligence],
  ['webcam', 51, 60, collectWebcamIntelligence],
  ['sensors-env', 61, 70, collectSensorsEnvIntelligence],
  ['udev-rules', 71, 80, collectUdevRulesIntelligence],
  ['media-automount', 81, 90, collectMediaAutomountIntelligence],
  ['logind-seats', 91, 100, collectLogindSeatsIntelligence],
  ['xdg-portals', 101, 110, collectXdgPortalsIntelligence],
  ['clipboard', 111, 120, collectClipboardIntelligence],
  ['mime-defaults', 121, 130, collectMimeDefaultsIntelligence],
  ['notifications', 131, 140, collectNotificationsIntelligence],
  ['a11y-desktop', 141, 150, collectA11yDesktopIntelligence],
  ['tokens-fido', 151, 160, collectTokensFidoIntelligence],
  ['secret-services', 161, 170, collectSecretServicesIntelligence],
  ['game-controllers', 171, 180, collectGameControllersIntelligence],
  ['desktop-search', 181, 190, collectDesktopSearchIntelligence],
  ['kiosk-classroom', 191, 200, collectKioskClassroomIntelligence],
];

test('collector matrix covers all 20 subsystems', () => {
  assert.equal(COLLECTORS.length, 20);
  assert.equal(SUBSYSTEMS.length, 20);
  for (const [key] of COLLECTORS) {
    assert.ok(SUBSYSTEMS.includes(key), key);
  }
});

for (const [key, start, end, collect] of COLLECTORS) {
  test(`collector ${key} emits features ${start}–${end} with shape`, async () => {
    const out = await collect();
    assert.ok(out && typeof out === 'object');
    assert.ok(out.features && typeof out.features === 'object');
    for (let id = start; id <= end; id += 1) {
      const f = out.features[id];
      assert.ok(f, `${key} missing feature ${id}`);
      assert.equal(typeof f.status, 'string');
      assert.ok(['ok', 'info', 'warning', 'error', 'unavailable'].includes(f.status), `${id} bad status ${f.status}`);
      assert.equal(typeof f.narrative, 'string');
      assert.ok(f.narrative.length > 0, `${id} empty narrative`);
      assert.ok(f.data === undefined || typeof f.data === 'object');
      assert.ok(Array.isArray(f.recommendations));
    }
  });
}

test('catalog titles match user feature names for group anchors', () => {
  const want = {
    1: 'USB Connection Timeline',
    11: 'Thunderbolt Authorization Center',
    21: 'Bluetooth Connection History',
    31: 'Input Device Event Viewer',
    41: 'Tablet Mapping Calibrator',
    51: 'Camera Capability Explorer',
    61: 'Ambient-Light Sensor Monitor',
    71: 'Udev Rule Builder',
    81: 'Removable Media Policy Manager',
    91: 'Session Topology Viewer',
    101: 'Portal Backend Inspector',
    111: 'Clipboard History with Secret Filtering',
    121: 'Default Application Resolver',
    131: 'Notification History Center',
    141: 'Accessibility Readiness Dashboard',
    151: 'Security Token Inventory',
    161: 'Secret-Service Backend Inspector',
    171: 'Game Controller Input Tester',
    181: 'Indexer Status Dashboard',
    191: 'Temporary Student Session Manager',
  };
  for (const [id, title] of Object.entries(want)) {
    assert.equal(LINUX_V6_FEATURES.find(f => f.id === Number(id))?.title, title);
  }
});
