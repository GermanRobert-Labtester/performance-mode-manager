import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseResolvectlStatistics,
  parseJournalDiskUsage,
  parseLsusbDevices,
  classifyUsbAutosuspend,
  parseCoredumpList,
  parseNvmeSmartLog,
  parseLogrotateFile,
  parseEnvironmentLine,
  recommendDnsOverTls,
  analyzeServiceRestartPolicy,
  categorizeKernelMessages,
  buildMotdHealthScript,
  parseSmartctlSummary,
} from '../branches/shared/monitoring/system-health-intelligence.js';

test('parseResolvectlStatistics computes hit rate and flags multi-upstream', () => {
  const text = `Cache Hits: 900\nCache Misses: 100\nCurrent Cache Size: 42\nDNS Servers: 1.1.1.1\nDNS Servers: 8.8.8.8\n`;
  const stats = parseResolvectlStatistics(text);
  assert.equal(stats.hitRatePct, 90);
  assert.equal(stats.multiUpstream, true);
});

test('parseJournalDiskUsage parses megabytes and severity', () => {
  const usage = parseJournalDiskUsage('Archived and active journals take up 512.0M in the file system.');
  assert.equal(usage.level, 'warning');
  assert.ok(usage.bytes > 500 * 1024 ** 2);
});

test('parseLsusbDevices extracts vendor/product', () => {
  const devs = parseLsusbDevices('Bus 001 Device 003: ID 046d:c534 Logitech USB Receiver');
  assert.equal(devs[0].id, '046d:c534');
});

test('classifyUsbAutosuspend interprets sysfs control values', () => {
  assert.equal(classifyUsbAutosuspend('auto').enabled, true);
  assert.equal(classifyUsbAutosuspend('on').enabled, false);
});

test('parseCoredumpList counts entries', () => {
  const list = parseCoredumpList('TIME PID UID GID SIG COREFILE EXE SIZE\nMon 2026 pid 1000 1000 11 core bin 1.2M');
  assert.equal(list.count, 1);
});

test('parseNvmeSmartLog warns on high percentage used', () => {
  const log = parseNvmeSmartLog('percentage_used : 85%\nmedia_errors : 0\n');
  assert.equal(log.level, 'warning');
});

test('SMART parsers represent missing counters as null instead of NaN', () => {
  assert.equal(parseNvmeSmartLog('temperature unavailable').percentageUsed, null);
  assert.equal(parseSmartctlSummary('SMART support is unavailable').powerOnHours, null);
});

test('parseLogrotateFile flags excessive retention', () => {
  const cfg = parseLogrotateFile('chatty', 'rotate 400\ndaily\n');
  assert.ok(cfg.issues.some(i => /retention/i.test(i)));
});

test('parseEnvironmentLine reads export assignments', () => {
  const row = parseEnvironmentLine('export MOZ_ENABLE_WAYLAND=1', '/etc/profile.d/moz.sh');
  assert.ok(row);
  assert.equal(row.name, 'MOZ_ENABLE_WAYLAND');
});

test('recommendDnsOverTls returns provider DNS', () => {
  const rec = recommendDnsOverTls('cloudflare');
  assert.match(rec.dns, /cloudflare/);
});

test('analyzeServiceRestartPolicy flags critical services without restart', () => {
  const audit = analyzeServiceRestartPolicy('pipewire.service', { Restart: 'no' });
  assert.ok(audit.issues.length > 0);
  assert.equal(audit.recommendation?.Restart, 'on-failure');
});

test('categorizeKernelMessages matches known patterns', () => {
  const rows = categorizeKernelMessages(['kernel: amdgpu: DMCUB error']);
  assert.equal(rows[0].match?.id, 'amdgpu-dmcub');
});

test('buildMotdHealthScript emits shell script', () => {
  const script = buildMotdHealthScript({ journal: { human: '100M' }, alerts: [] });
  assert.match(script, /^#!/);
  assert.match(script, /Journal/);
});
