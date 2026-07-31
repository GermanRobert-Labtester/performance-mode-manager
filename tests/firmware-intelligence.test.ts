import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categorizeFwupdDevice,
  normalizeFwupdDevice,
  policyActionForUpdate,
  canScheduleFirmwareUpdate,
  parseNvidiaGspFirmware,
  resolveOemChannel,
  estimatePsuLoad,
  recommendAdaptiveThermal,
} from '../branches/shared/monitoring/firmware-intelligence.js';

test('categorizeFwupdDevice classifies CPU and SSD entries', () => {
  assert.equal(categorizeFwupdDevice({ Name: 'Ryzen 5 7530U with Radeon Graphics' }), 'cpu-microcode');
  assert.equal(categorizeFwupdDevice({ Summary: 'NVM Express solid state drive' }), 'ssd');
  assert.equal(categorizeFwupdDevice({ Name: 'System Firmware' }), 'bios');
});

test('normalizeFwupdDevice maps fwupd flags', () => {
  const device = normalizeFwupdDevice({
    DeviceId: 'abc123',
    Name: 'System Firmware',
    Version: '1.0',
    Flags: ['internal', 'updatable'],
  });
  assert.equal(device.category, 'bios');
  assert.equal(device.updatable, true);
});

test('policyActionForUpdate uses stored policies', () => {
  const bios = policyActionForUpdate('bios', { bios: 'confirm' });
  assert.equal(bios.action, 'confirm');
  assert.equal(bios.risk, 'high');
});

test('policyActionForUpdate rejects malformed persisted policy values', () => {
  assert.equal(policyActionForUpdate('bios', { bios: 'install-now', other: 'never' }).action, 'never');
  assert.equal(policyActionForUpdate('bios', { bios: 'install-now', other: 1 }).action, 'notify');
});

test('canScheduleFirmwareUpdate blocks updates without AC when required', () => {
  const result = canScheduleFirmwareUpdate({ requiresAc: true }, { onAc: false });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some(r => /AC power/i.test(r)));
});

test('parseNvidiaGspFirmware extracts GSP version', () => {
  const parsed = parseNvidiaGspFirmware('GSP Firmware Version : N/A\nGPU Firmware : N/A');
  assert.equal(parsed.gspVersion, 'N/A');
});

test('resolveOemChannel maps Lenovo systems', () => {
  const channel = resolveOemChannel('LENOVO', '82XM');
  assert.equal(channel.channel, 'lenovo');
  assert.ok(channel.supportUrl?.includes('lenovo.com'));
});

test('estimatePsuLoad flags low-efficiency band', () => {
  const est = estimatePsuLoad({ cpuW: 5, gpuW: 3, miscW: 4 }, 65);
  assert.equal(est.efficiencyBand, 'low-efficiency');
  assert.ok(est.loadPct != null && est.loadPct < 20);
});

test('recommendAdaptiveThermal suggests battery profile when headroom is critical', () => {
  const actions = recommendAdaptiveThermal({ headroomC: 3, throttling: true, onBattery: false });
  assert.ok(actions.some(action => action.type === 'ryzenadj-profile' && action.profileId === 'battery'));
});
