import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyDnsLatency,
  recommendNetworkSysctl,
  buildSysctlDropIn,
  parseIwLink,
  parsePingRtt,
  classifyNetworkBottleneck,
} from '../branches/shared/monitoring/network-intelligence.js';

test('classifyDnsLatency marks slow lookups', () => {
  assert.equal(classifyDnsLatency(220).slow, true);
  assert.equal(classifyDnsLatency(40).slow, false);
});

test('recommendNetworkSysctl suggests BBR on higher RTT wired links', () => {
  const recs = recommendNetworkSysctl({ linkMbps: 200, rttMs: 45, isWifi: false, current: {} });
  assert.ok(recs.some(row => row.key === 'net.ipv4.tcp_congestion_control' && row.value === 'bbr'));
});

test('buildSysctlDropIn formats a drop-in file', () => {
  const dropIn = buildSysctlDropIn([
    { key: 'net.core.somaxconn', value: 4096, current: null, reason: 'test' },
  ]);
  assert.ok(dropIn);
  assert.match(dropIn.content, /net\.core\.somaxconn = 4096/);
});

test('buildSysctlDropIn excludes injected keys and values', () => {
  assert.equal(buildSysctlDropIn([
    { key: 'net.core.good\nvm.evil', value: '1', current: null, reason: 'invalid' },
  ]), null);
});

test('parseIwLink reads Wi-Fi signal', () => {
  const link = parseIwLink('signal: -62 dBm\ntx bitrate: 390.0 MBit/s');
  assert.equal(link.signalDbm, -62);
});

test('parsePingRtt extracts average RTT', () => {
  const rtt = parsePingRtt('rtt min/avg/max/mdev = 1.2/3.4/5.6/0.7 ms');
  assert.equal(rtt, 3.4);
});

test('classifyNetworkBottleneck prioritizes weak Wi-Fi', () => {
  const result = classifyNetworkBottleneck({ wifiSignalDbm: -78, dnsLatencyMs: 40 });
  assert.equal(result.primary, 'wifi-signal');
});
