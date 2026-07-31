import assert from 'node:assert/strict';
import test from 'node:test';
import { collectLinuxFeatureHits } from '../branches/gui/ipc/linux-feature-explain.js';

test('Linux feature explanation narrows collector values before search', () => {
  assert.deepEqual(collectLinuxFeatureHits({
    3: { status: 'ok', narrative: 'WireGuard interface is healthy', data: { mtu: 1420 } },
    invalid: { status: 'ok', narrative: 'WireGuard but invalid id' },
    4: null,
    5: { status: 42, narrative: 'WireGuard status is not typed' },
  }, 'wireguard', 10), [
    { id: 3, status: 'ok', narrative: 'WireGuard interface is healthy' },
    { id: 5, status: 'unknown', narrative: 'WireGuard status is not typed' },
  ]);
});

test('Linux feature explanation tolerates cyclic collector data', () => {
  const data: { self?: unknown } = {};
  data.self = data;
  assert.deepEqual(collectLinuxFeatureHits({
    7: { status: 'warning', narrative: 'Cyclic collector payload', data },
  }, 'cyclic', 1), [
    { id: 7, status: 'warning', narrative: 'Cyclic collector payload' },
  ]);
});
