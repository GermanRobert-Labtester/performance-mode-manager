// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  asBlockDevice, asIoScheduler, asMaskableService, asEnableTimer, asIntelligenceFix,
  asNetworkSysctlEntries, asEppValue
} from '../branches/shared/ipc-validate.js';

test('intelligence fix validators accept only allow-listed values', () => {
  assert.equal(asBlockDevice('nvme0n1'), 'nvme0n1');
  assert.equal(asBlockDevice('../evil'), null);
  assert.equal(asIoScheduler('none'), 'none');
  assert.equal(asIoScheduler('totally-made-up'), null);
  assert.equal(asMaskableService('NetworkManager-wait-online'), 'NetworkManager-wait-online');
  assert.equal(asMaskableService('sshd'), null);
  assert.equal(asEnableTimer('fstrim'), 'fstrim');
  assert.deepEqual(asIntelligenceFix({ type: 'disableZswap', params: {} }), {
    type: 'disableZswap',
    params: {},
  });
  assert.deepEqual(asIntelligenceFix({
    type: 'applyIoScheduler',
    params: { device: 'nvme0n1', scheduler: 'none' },
  }), {
    type: 'applyIoScheduler',
    params: { device: 'nvme0n1', scheduler: 'none' },
  });
  assert.equal(asIntelligenceFix({ type: 'stopService', params: {} }), null);
  assert.equal(asEppValue('performance'), 'performance');
  assert.equal(asEppValue('dangerous'), null);
  assert.deepEqual(asNetworkSysctlEntries([
    { key: 'net.core.somaxconn', value: '4096' },
  ]), [{ key: 'net.core.somaxconn', value: '4096' }]);
  assert.deepEqual(asIntelligenceFix({
    type: 'setEpp',
    params: { value: 'balance_performance' },
  }), { type: 'setEpp', params: { value: 'balance_performance' } });
});