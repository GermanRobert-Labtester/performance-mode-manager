import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseFirmwareCommand,
  parseFirmwareSnapshot,
} from '../branches/gui/gui-firmware.js';

const DEVICE_ID = 'a'.repeat(32);

test('firmware renderer validates device identities, policies, and external links', () => {
  const snapshot = parseFirmwareSnapshot({
    fwupd: {
      refreshTimer: { enabled: true },
      updates: [
        { id: DEVICE_ID, updateName: '<BIOS update>', updateVersion: '2.0', category: 'bios' },
        { id: '../../bad', updateName: 'bad', category: 'bios' },
      ],
    },
    devices: [
      { id: DEVICE_ID, name: '<System Firmware>', category: 'bios', internal: true, policy: { action: 'confirm' } },
      { id: 'bad', name: 'Unknown', category: 'shell', updatable: true },
    ],
    policies: { bios: 'confirm', shell: 'always' },
    staging: { queue: [{ name: '<queued>', category: 'bios' }] },
    oem: {
      dmi: { product_name: '<laptop>' },
      channel: { supportUrl: 'javascript:alert(1)', note: '<OEM note>' },
    },
    nvidia: { available: true, gsp: { gspVersion: '<gsp>' }, vbios: '<vbios>' },
    validation: { available: true, regressions: [{ type: '<benchmark>' }] },
  });

  assert.ok(snapshot);
  assert.equal(snapshot.updates.length, 1);
  assert.equal(snapshot.devices.length, 1);
  assert.deepEqual(snapshot.policies, [{ category: 'bios', action: 'confirm' }]);
  assert.equal(snapshot.oem.supportUrl, null);
  assert.equal(snapshot.nvidia.gspVersion, '<gsp>');
  assert.deepEqual(snapshot.validation.regressions, ['<benchmark>']);
  assert.equal(parseFirmwareSnapshot(null), null);
});

test('firmware renderer permits only validated closed commands', () => {
  const snapshot = parseFirmwareSnapshot({
    fwupd: { updates: [{ id: DEVICE_ID, updateName: 'BIOS', category: 'bios' }] },
  });
  assert.ok(snapshot);
  assert.deepEqual(parseFirmwareCommand('stage-updates', {}, snapshot), {
    action: 'stage-updates', ids: [DEVICE_ID], freshAuth: false,
  });
  assert.deepEqual(parseFirmwareCommand('apply-update', { deviceId: DEVICE_ID }, snapshot), {
    action: 'apply-update', id: DEVICE_ID, freshAuth: true,
  });
  assert.deepEqual(parseFirmwareCommand('set-policy', { category: 'bios', policy: 'confirm' }, snapshot), {
    action: 'set-policy', category: 'bios', policy: 'confirm', freshAuth: false,
  });
  assert.deepEqual(parseFirmwareCommand('battery-threshold', {}, snapshot), {
    action: 'battery-threshold', freshAuth: true,
  });
  assert.equal(parseFirmwareCommand('stage-updates', {}, null), null);
  assert.equal(parseFirmwareCommand('apply-update', { deviceId: 'short' }, snapshot), null);
  assert.equal(parseFirmwareCommand('set-policy', { category: 'bios', policy: 'always' }, snapshot), null);
  assert.equal(parseFirmwareCommand('shell', {}, snapshot), null);
});

test('firmware renderer accepts only HTTPS OEM support URLs', () => {
  const https = parseFirmwareSnapshot({
    oem: { channel: { supportUrl: 'https://example.com/support' } },
  });
  const http = parseFirmwareSnapshot({
    oem: { channel: { supportUrl: 'http://example.com/support' } },
  });
  assert.equal(https?.oem.supportUrl, 'https://example.com/support');
  assert.equal(http?.oem.supportUrl, null);
});
