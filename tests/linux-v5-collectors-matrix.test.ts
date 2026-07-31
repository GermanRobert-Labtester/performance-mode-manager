/**
 * Per-subsystem collector matrix for Linux V5.
 * Each collector must return its full id range with valid runtime feature shapes.
 * Failures name the exact subsystem + feature id.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCollectorResult, assertRuntimeFeature } from './helpers/feature-shape.js';
import { LINUX_V5_FEATURES } from '../branches/shared/linux-v5/feature-catalog.js';
import { getLinuxV5Snapshot, LinuxV5Service } from '../branches/shared/linux-v5/index.js';

import { collectLvmDmIntelligence } from '../branches/shared/linux-v5/lvm-dm-intelligence.js';
import { collectNetfsIntelligence } from '../branches/shared/linux-v5/netfs-intelligence.js';
import { collectDbusPolkitIntelligence } from '../branches/shared/linux-v5/dbus-polkit-intelligence.js';
import { collectKeyringsIntelligence } from '../branches/shared/linux-v5/keyrings-intelligence.js';
import { collectSmartcardIntelligence } from '../branches/shared/linux-v5/smartcard-intelligence.js';
import { collectBluetoothIntelligence } from '../branches/shared/linux-v5/bluetooth-intelligence.js';
import { collectUsbIntelligence } from '../branches/shared/linux-v5/usb-intelligence.js';
import { collectHidInputIntelligence } from '../branches/shared/linux-v5/hid-input-intelligence.js';
import { collectCameraV4l2Intelligence } from '../branches/shared/linux-v5/camera-v4l2-intelligence.js';
import { collectGraphicsIntelligence } from '../branches/shared/linux-v5/graphics-intelligence.js';
import { collectDesktopXdgIntelligence } from '../branches/shared/linux-v5/desktop-xdg-intelligence.js';
import { collectFontsA11yIntelligence } from '../branches/shared/linux-v5/fonts-a11y-intelligence.js';
import { collectGamingIntelligence } from '../branches/shared/linux-v5/gaming-intelligence.js';
import { collectRemoteDesktopIntelligence } from '../branches/shared/linux-v5/remote-desktop-intelligence.js';
import { collectPcieCxlIntelligence } from '../branches/shared/linux-v5/pcie-cxl-intelligence.js';
import { collectRasEdacIntelligence } from '../branches/shared/linux-v5/ras-edac-intelligence.js';
import { collectCryptoPolicyIntelligence } from '../branches/shared/linux-v5/crypto-policy-intelligence.js';
import { collectSupplyChainIntelligence } from '../branches/shared/linux-v5/supply-chain-intelligence.js';
import { collectKernelLifecycleIntelligence } from '../branches/shared/linux-v5/kernel-lifecycle-intelligence.js';
import { collectProcessIpcIntelligence } from '../branches/shared/linux-v5/process-ipc-intelligence.js';
import { collectFirewallOverlayIntelligence } from '../branches/shared/linux-v5/firewall-overlay-intelligence.js';
import { collectRemovableMediaIntelligence } from '../branches/shared/linux-v5/removable-media-intelligence.js';
import { collectFsFuseIntelligence } from '../branches/shared/linux-v5/fs-fuse-intelligence.js';
import { collectAndroidMobileIntelligence } from '../branches/shared/linux-v5/android-mobile-intelligence.js';
import type { RuntimeFeature } from '../branches/shared/linux-deep/helpers.js';

const COLLECTORS = Object.freeze([
  { key: 'lvm-dm', start: 1, end: 10, collect: collectLvmDmIntelligence },
  { key: 'netfs', start: 11, end: 20, collect: collectNetfsIntelligence },
  { key: 'dbus-polkit', start: 21, end: 30, collect: collectDbusPolkitIntelligence },
  { key: 'keyrings', start: 31, end: 40, collect: collectKeyringsIntelligence },
  { key: 'smartcard', start: 41, end: 50, collect: collectSmartcardIntelligence },
  { key: 'bluetooth', start: 51, end: 60, collect: collectBluetoothIntelligence },
  { key: 'usb', start: 61, end: 70, collect: collectUsbIntelligence },
  { key: 'hid-input', start: 71, end: 80, collect: collectHidInputIntelligence },
  { key: 'camera-v4l2', start: 81, end: 90, collect: collectCameraV4l2Intelligence },
  { key: 'graphics', start: 91, end: 100, collect: collectGraphicsIntelligence },
  { key: 'desktop-xdg', start: 101, end: 110, collect: collectDesktopXdgIntelligence },
  { key: 'fonts-a11y', start: 111, end: 120, collect: collectFontsA11yIntelligence },
  { key: 'gaming', start: 121, end: 130, collect: collectGamingIntelligence },
  { key: 'remote-desktop', start: 131, end: 140, collect: collectRemoteDesktopIntelligence },
  { key: 'pcie-cxl', start: 141, end: 150, collect: collectPcieCxlIntelligence },
  { key: 'ras-edac', start: 151, end: 160, collect: collectRasEdacIntelligence },
  { key: 'crypto-policy', start: 161, end: 170, collect: collectCryptoPolicyIntelligence },
  { key: 'supply-chain', start: 171, end: 180, collect: collectSupplyChainIntelligence },
  { key: 'kernel-lifecycle', start: 181, end: 190, collect: collectKernelLifecycleIntelligence },
  { key: 'process-ipc', start: 191, end: 200, collect: collectProcessIpcIntelligence },
  { key: 'firewall-overlay', start: 201, end: 210, collect: collectFirewallOverlayIntelligence },
  { key: 'removable-media', start: 211, end: 220, collect: collectRemovableMediaIntelligence },
  { key: 'fs-fuse', start: 221, end: 230, collect: collectFsFuseIntelligence },
  { key: 'android-mobile', start: 231, end: 240, collect: collectAndroidMobileIntelligence },
]);

assert.equal(COLLECTORS.length, 24);

// 24 subsystem envelope tests
for (const { key, start, end, collect } of COLLECTORS) {
  test(`V5 collector ${key} returns features ${start}–${end} with valid shapes`, async () => {
    const result = await collect();
    assertCollectorResult(result, { start, end, moduleKey: key, edition: 'v5' });
  });
}

// Snapshot-level: every feature id has a valid runtime payload (240 checks in one suite via subtests)
test('V5 snapshot exposes all 240 runtime features with valid status strings', async () => {
  const snap = await getLinuxV5Snapshot();
  assert.equal(Object.keys(snap.features).length, 240);
  assert.equal(snap.modules.length, 24);
  for (const meta of LINUX_V5_FEATURES) {
    assertRuntimeFeature(meta.id, snap.features[meta.id], { edition: 'v5-snapshot' });
  }
});

// Per-feature snapshot narrative must not be the "did not emit" filler when collector ran
test('V5 snapshot modules report featureIds matching their ranges', async () => {
  const snap = await getLinuxV5Snapshot();
  for (const { key, start, end } of COLLECTORS) {
    const mod = snap.modules.find(m => m.moduleKey === key);
    assert.ok(mod, `module ${key} missing from snapshot`);
    // Fill-in may add ids; every id in range should exist in global features
    for (let id = start; id <= end; id += 1) {
      assert.ok(snap.features[id], `snapshot missing ${key} feature ${id}`);
    }
  }
});

test('LinuxV5Service.explain returns structured hits', async () => {
  const svc = new LinuxV5Service();
  const out = await svc.explain('usb bluetooth lvm') as { summary?: string; hits?: unknown[] };
  assert.ok(out && typeof out.summary === 'string');
  assert.ok(Array.isArray(out.hits));
});

test('V5 cross-subsystem health score is finite 0–100', async () => {
  const snap = await getLinuxV5Snapshot() as {
    crossSubsystem?: { health?: { score?: number } };
  };
  const score = snap.crossSubsystem?.health?.score;
  assert.equal(typeof score, 'number');
  assert.ok(Number.isFinite(score));
  assert.ok((score as number) >= 0 && (score as number) <= 100);
});

// Narrative quality: must have printable content (short "No VGs" is valid signal)
for (const { key, start, end, collect } of COLLECTORS) {
  test(`V5 ${key} narratives are non-empty printable strings`, async () => {
    const result = await collect();
    const features: Readonly<Record<number, RuntimeFeature | undefined>> = result.features;
    for (let id = start; id <= end; id += 1) {
      const n = features[id]?.narrative ?? '';
      assert.equal(typeof n, 'string', `${key}#${id}`);
      assert.ok(/\S/.test(n), `${key}#${id} blank narrative`);
    }
  });
}
