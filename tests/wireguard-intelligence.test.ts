import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyWireGuardHealth,
  parseWgShow,
} from '../branches/shared/monitoring/wireguard-intelligence.js';

test('WireGuard parser owns handshake fields per peer', () => {
  const interfaces = parseWgShow([
    'interface: wg0',
    '  public key: interface-key',
    'peer: peer-one',
    '  endpoint: 192.0.2.1:51820',
    '  latest handshake: 2 minutes ago',
    'peer: peer-two',
    '  endpoint: 192.0.2.2:51820',
    '  latest handshake: 3 days ago',
  ].join('\n'));

  assert.equal(interfaces[0]?.publicKey, 'interface-key');
  assert.equal(interfaces[0]?.peers.length, 2);
  assert.equal(interfaces[0]?.peers[0]?.endpoint, '192.0.2.1:51820');
  assert.equal(interfaces[0]?.peers[1]?.latestHandshake, '3 days ago');
  assert.equal(classifyWireGuardHealth(interfaces).level, 'warning');
});
