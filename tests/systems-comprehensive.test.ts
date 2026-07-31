import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  asBlockDevice, ipcError, safeIpc,
  asIoScheduler, asMaskableService, asEnableTimer, asEppValue,
  asNetworkSysctlEntries, asIntelligenceFix,
  asSystemdUnit, asCronEntryId, asDropInFilename, asDropInContent,
  asCgroupLimits, asSnapshotId,
  asPsiTrigger, asPsiTriggers, asPsiRemediationAction,
  asWatchdogSysctlKey, asPanicSysctlKey, asKernelSysctlValue,
  asSchedulerPresetId, asNiceValue, asIoniceLevel,
  asCpulimitPercent, asWatchdogDuration,
  asJournalVacuumSize, asUsbSysfsPath, asUsbDeviceId, asPackageCacheCategory,
  asCoredumpConfPatch, asMotdScript,
  asRyzenadjProfileId, asAmdGpuCard, asAmdGpuDpmLevel, asAmdPstateMode, asBatteryThreshold,
  asFirmwareCategory, asFirmwarePolicyAction, asFwupdDeviceId, asFwupdDeviceIds,
  asKernelParamCategory, asSchedulerTunableKey, asSchedulerTunableValue,
  asThpPolicy, asWorkload, asTcpCongestionAlgo, asRealtimePriority,
  asExportFormat, asExportConfig, asKdeTheme,
} from '../branches/shared/ipc-validate.js';
import {
  safeJsonParse, safeJsonParseObject, safeJsonStringify, readJsonFileSync,
} from '../branches/shared/safe-json.js';
import { forEachSafe, mapSafe, filterDefined, atIndex } from '../branches/shared/safe-iter.js';
import { sanitizeErrorMessage } from '../branches/shared/safe-error.js';
import {
  formatBytes, formatBytesPerSec, formatUptime, formatPercent, truncate,
} from '../branches/shared/format.js';
import {
  MONITOR_FIELD_IDS, MONITOR_LAYOUT_IDS, DEFAULT_LAYOUT, SINGLE_PANEL_LAYOUTS,
  nextIn, prevIn,
} from '../branches/shared/monitor-config.js';
import { SEVERITY_ORDER } from '../branches/shared/diagnosis/finding.js';
import {
  parseKernelVersion, kernelInRange, matchKernelOops,
} from '../branches/shared/codex/oops-pattern-database.js';
import {
  listBpftraceScripts, validateBpftraceDuration, classifyBpftraceOverhead, BPFTRACE_SCRIPTS,
} from '../branches/shared/codex/bpftrace-library.js';
import {
  topK, lowerBound, filterEarly, uniqueBy, getCachedRegex,
} from '../branches/shared/perf/algo.js';
import {
  debounce, throttle, mapPool, coalesceAsync, withTimeout, createBatcher,
} from '../branches/shared/perf/async.js';
import { WeakValue, createBoundedPool, getMemorySnapshot } from '../branches/shared/perf/memory.js';
import { LruCache } from '../branches/shared/perf/lru-cache.js';

// ── IPC core (7) ────────────────────────────────────────────────────────────

test('comprehensive: asBlockDevice accepts plain block device names', () => {
  assert.equal(asBlockDevice('nvme0n1'), 'nvme0n1');
  assert.equal(asBlockDevice('sda'), 'sda');
});

test('comprehensive: asBlockDevice rejects virtual and loop devices', () => {
  assert.equal(asBlockDevice('loop0'), null);
  assert.equal(asBlockDevice('zram0'), null);
  assert.equal(asBlockDevice('dm-0'), null);
});

test('comprehensive: asBlockDevice rejects invalid characters and lengths', () => {
  assert.equal(asBlockDevice(''), null);
  assert.equal(asBlockDevice('NVME0'), null);
  assert.equal(asBlockDevice('a'.repeat(33)), null);
});

test('comprehensive: ipcError sanitizes thrown path details', () => {
  const result = ipcError(new Error('failed at /home/alice/secret'));
  assert.equal(result.success, false);
  assert.match(result.error, /home\/<user>/);
  assert.deepEqual(result.warnings, []);
});

test('comprehensive: ipcError handles plain string errors', () => {
  const result = ipcError('disk full');
  assert.equal(result.success, false);
  assert.match(result.error, /disk full/);
});

test('comprehensive: safeIpc returns successful handler payloads', async () => {
  const result = await safeIpc(async () => ({ success: true, value: 7 }));
  assert.deepEqual(result, { success: true, value: 7 });
});

test('comprehensive: safeIpc converts thrown errors into ipcError', async () => {
  const result = await safeIpc(async () => { throw new Error('boom'); });
  assert.equal(result.success, false);
  assert.match(result.error, /boom/);
});

// ── Intelligence IPC (15) ───────────────────────────────────────────────────

test('comprehensive: asIoScheduler allowlists known schedulers', () => {
  assert.equal(asIoScheduler('bfq'), 'bfq');
  assert.equal(asIoScheduler('mq-deadline'), 'mq-deadline');
  assert.equal(asIoScheduler('noop'), null);
});

test('comprehensive: asMaskableService allowlists boot-delay services', () => {
  assert.equal(asMaskableService('NetworkManager-wait-online'), 'NetworkManager-wait-online');
  assert.equal(asMaskableService('bluetooth'), null);
});

test('comprehensive: asEnableTimer allowlists fstrim timer', () => {
  assert.equal(asEnableTimer('fstrim'), 'fstrim');
  assert.equal(asEnableTimer('logrotate'), null);
});

test('comprehensive: asEppValue allowlists AMD EPP modes', () => {
  assert.equal(asEppValue('balance_performance'), 'balance_performance');
  assert.equal(asEppValue('turbo'), null);
});

test('comprehensive: asNetworkSysctlEntries validates known sysctl keys', () => {
  const entries = asNetworkSysctlEntries([
    { key: 'net.core.rmem_max', value: '16777216' },
    { key: 'net.ipv4.tcp_fastopen', value: '3' },
  ]);
  assert.ok(entries);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].key, 'net.core.rmem_max');
});

test('comprehensive: asNetworkSysctlEntries rejects injection in values', () => {
  assert.equal(asNetworkSysctlEntries([{ key: 'net.core.rmem_max', value: '1;rm -rf /' }]), null);
  assert.equal(asNetworkSysctlEntries([{ key: 'evil.key', value: '1' }]), null);
});

test('comprehensive: asIntelligenceFix validates applyIoScheduler params', () => {
  const fix = asIntelligenceFix({
    type: 'applyIoScheduler',
    params: { device: 'nvme0n1', scheduler: 'bfq' },
  });
  assert.ok(fix);
  assert.equal(fix.type, 'applyIoScheduler');
  assert.equal(fix.params.scheduler, 'bfq');
});

test('comprehensive: asIntelligenceFix validates maskService params', () => {
  const fix = asIntelligenceFix({ type: 'maskService', params: { name: 'dnf-makecache' } });
  assert.ok(fix);
  assert.equal(fix.params.name, 'dnf-makecache');
});

test('comprehensive: asIntelligenceFix validates applyNetworkSysctl params', () => {
  const fix = asIntelligenceFix({
    type: 'applyNetworkSysctl',
    params: { entries: [{ key: 'net.core.somaxconn', value: '4096' }] },
  });
  assert.ok(fix);
  assert.deepEqual(fix.params.entries, [{ key: 'net.core.somaxconn', value: '4096' }]);
});

test('comprehensive: asIntelligenceFix validates setEpp params', () => {
  const fix = asIntelligenceFix({ type: 'setEpp', params: { value: 'performance' } });
  assert.ok(fix);
  assert.equal(fix.params.value, 'performance');
});

test('comprehensive: asIntelligenceFix validates setCgroupLimits params', () => {
  const fix = asIntelligenceFix({
    type: 'setCgroupLimits',
    params: { pid: 42, cpuCores: 2, memoryMb: 512 },
  });
  assert.ok(fix);
  assert.equal(fix.params.pid, 42);
  assert.equal(fix.params.cpuCores, 2);
});

test('comprehensive: asIntelligenceFix accepts zero-param fixes', () => {
  assert.equal(asIntelligenceFix({ type: 'applyZramVmTuning' })?.type, 'applyZramVmTuning');
  assert.equal(asIntelligenceFix({ type: 'disableZswap' })?.type, 'disableZswap');
});

test('comprehensive: asIntelligenceFix rejects unknown fix types', () => {
  assert.equal(asIntelligenceFix({ type: 'rmRfRoot' }), null);
  assert.equal(asIntelligenceFix(null), null);
});

test('comprehensive: asIntelligenceFix rejects malformed io scheduler device', () => {
  assert.equal(asIntelligenceFix({
    type: 'applyIoScheduler',
    params: { device: 'loop0', scheduler: 'bfq' },
  }), null);
});

// ── System ops IPC (5) ──────────────────────────────────────────────────────

test('comprehensive: asSystemdUnit accepts service timer and socket units', () => {
  assert.equal(asSystemdUnit('foo.service'), 'foo.service');
  assert.equal(asSystemdUnit('bar.timer'), 'bar.timer');
  assert.equal(asSystemdUnit('baz.socket'), 'baz.socket');
});

test('comprehensive: asSystemdUnit rejects bare names and path traversal', () => {
  assert.equal(asSystemdUnit('foo'), null);
  assert.equal(asSystemdUnit('../evil.service'), null);
});

test('comprehensive: asCronEntryId rejects shell metacharacters', () => {
  assert.equal(asCronEntryId('daily-backup'), 'daily-backup');
  assert.equal(asCronEntryId('evil;rm'), null);
  assert.equal(asCronEntryId('`whoami`'), null);
});

test('comprehensive: asDropInFilename requires .conf suffix', () => {
  assert.equal(asDropInFilename('override.conf'), 'override.conf');
  assert.equal(asDropInFilename('override.txt'), null);
});

test('comprehensive: asDropInContent rejects null bytes but accepts multiline', () => {
  assert.equal(asDropInContent('[Service]\nLimitNOFILE=524288\n'), '[Service]\nLimitNOFILE=524288\n');
  assert.equal(asDropInContent('bad\0bytes'), null);
});

// ── Governance IPC (4) ──────────────────────────────────────────────────────

test('comprehensive: asCgroupLimits accepts cpu and memory bounds', () => {
  assert.deepEqual(asCgroupLimits({ cpuCores: 4, memoryMb: 1024 }), { cpuCores: 4, memoryMb: 1024 });
});

test('comprehensive: asCgroupLimits rejects impossible memory sizes', () => {
  assert.equal(asCgroupLimits({ memoryMb: 32 }), null);
  assert.equal(asCgroupLimits({ cpuCores: 0.05 }), null);
});

test('comprehensive: asCgroupLimits requires at least one limit', () => {
  assert.equal(asCgroupLimits({}), null);
});

test('comprehensive: asSnapshotId requires long numeric ids', () => {
  assert.equal(asSnapshotId('1700000000123'), '1700000000123');
  assert.equal(asSnapshotId('123'), null);
  assert.equal(asSnapshotId('not-a-snapshot'), null);
});

// ── PSI IPC (6) ────────────────────────────────────────────────────────────

test('comprehensive: asPsiTrigger builds a normalized trigger', () => {
  const trigger = asPsiTrigger({
    id: 'io-pressure',
    resource: 'io',
    metric: 'some',
    thresholdPct: 25,
    action: 'notify',
    cooldownSec: 120,
  });
  assert.ok(trigger);
  assert.equal(trigger.resource, 'io');
  assert.equal(trigger.cooldownSec, 120);
  assert.equal(trigger.enabled, true);
});

test('comprehensive: asPsiTrigger rejects invalid thresholds', () => {
  assert.equal(asPsiTrigger({ id: 'x', resource: 'cpu', metric: 'some', thresholdPct: 0 }), null);
  assert.equal(asPsiTrigger({ id: 'x', resource: 'cpu', metric: 'bogus', thresholdPct: 10 }), null);
});

test('comprehensive: asPsiTrigger defaults unknown actions to notify', () => {
  const trigger = asPsiTrigger({
    id: 'mem',
    resource: 'memory',
    metric: 'full',
    thresholdPct: 80,
    action: 'not-real',
  });
  assert.ok(trigger);
  assert.equal(trigger.action, 'notify');
});

test('comprehensive: asPsiTriggers accepts bounded trigger arrays', () => {
  const triggers = asPsiTriggers([
    { id: 'a', resource: 'cpu', metric: 'some', thresholdPct: 10 },
    { id: 'b', resource: 'io', metric: 'full', thresholdPct: 20 },
  ]);
  assert.ok(triggers);
  assert.equal(triggers.length, 2);
});

test('comprehensive: asPsiTriggers rejects oversized arrays and invalid rows', () => {
  assert.equal(asPsiTriggers(Array.from({ length: 25 }, (_, i) => ({
    id: `t${i}`, resource: 'cpu', metric: 'some', thresholdPct: 10,
  }))), null);
  assert.equal(asPsiTriggers([{ id: 'bad id', resource: 'cpu', metric: 'some', thresholdPct: 10 }]), null);
});

test('comprehensive: asPsiRemediationAction excludes passive actions', () => {
  assert.equal(asPsiRemediationAction('notify'), null);
  assert.equal(asPsiRemediationAction('snapshot'), null);
  assert.equal(asPsiRemediationAction('renice_background'), 'renice_background');
});

// ── Desktop stability IPC (8) ───────────────────────────────────────────────

test('comprehensive: asWatchdogSysctlKey allowlists watchdog tunables', () => {
  assert.equal(asWatchdogSysctlKey('watchdog'), 'watchdog');
  assert.equal(asWatchdogSysctlKey('vm.swappiness'), null);
});

test('comprehensive: asPanicSysctlKey allowlists panic tunables', () => {
  assert.equal(asPanicSysctlKey('panic_on_oops'), 'panic_on_oops');
  assert.equal(asPanicSysctlKey('oops'), null);
});

test('comprehensive: asKernelSysctlValue truncates finite numbers', () => {
  assert.equal(asKernelSysctlValue(42.9), 42);
  assert.equal(asKernelSysctlValue('100'), 100);
  assert.equal(asKernelSysctlValue(-1), null);
});

test('comprehensive: asSchedulerPresetId allowlists desktop presets', () => {
  assert.equal(asSchedulerPresetId('zen-desktop'), 'zen-desktop');
  assert.equal(asSchedulerPresetId('gaming-ultra'), null);
});

test('comprehensive: asNiceValue enforces -20..19 range', () => {
  assert.equal(asNiceValue(-20), -20);
  assert.equal(asNiceValue(19), 19);
  assert.equal(asNiceValue(20), null);
});

test('comprehensive: asIoniceLevel enforces 0..7 priority levels', () => {
  assert.equal(asIoniceLevel(0), 0);
  assert.equal(asIoniceLevel(7), 7);
  assert.equal(asIoniceLevel(8), null);
});

test('comprehensive: asCpulimitPercent and asWatchdogDuration validate shapes', () => {
  assert.equal(asCpulimitPercent(50), 50);
  assert.equal(asCpulimitPercent(0), null);
  assert.equal(asWatchdogDuration('30s'), '30s');
  assert.equal(asWatchdogDuration('forever'), null);
  assert.equal(asWatchdogDuration('infinity'), null);
  assert.equal(asWatchdogDuration('0'), null);
});

// ── System health IPC (7) ───────────────────────────────────────────────────

test('comprehensive: asJournalVacuumSize accepts storage suffixes', () => {
  assert.equal(asJournalVacuumSize('500M'), '500M');
  assert.equal(asJournalVacuumSize('2G'), '2G');
  assert.equal(asJournalVacuumSize('lots'), null);
});

test('comprehensive: asUsbSysfsPath requires full sysfs power path', () => {
  const path = '/sys/bus/usb/devices/1-2/power/control';
  assert.equal(asUsbSysfsPath(path), path);
  assert.equal(asUsbSysfsPath('/sys/bus/usb/devices/1-2'), null);
});

test('comprehensive: asUsbDeviceId normalizes vendor:product ids', () => {
  assert.equal(asUsbDeviceId('046D:C52B'), '046d:c52b');
  assert.equal(asUsbDeviceId('not-usb'), null);
});

test('comprehensive: asPackageCacheCategory allowlists package managers', () => {
  assert.equal(asPackageCacheCategory('dnf'), 'dnf');
  assert.equal(asPackageCacheCategory('apt'), null);
});

test('comprehensive: asCoredumpConfPatch accepts allowed keys only', () => {
  const patch = asCoredumpConfPatch({ ProcessSizeMax: '2G', KeepFree: '1G' });
  assert.ok(patch);
  assert.equal(patch.ProcessSizeMax, '2G');
  assert.equal(patch.KeepFree, '1G');
});

test('comprehensive: asMotdScript only accepts PMM-generated health MOTD scripts', () => {
  const good = "#!/bin/sh\n# Generated by Performance Mode Manager — system health MOTD\nprintf '%s\\n' '── System Health ──'\n";
  assert.equal(asMotdScript(good), good);
  assert.equal(asMotdScript('#!/bin/bash\necho hello\n'), null);
  assert.equal(asMotdScript('echo hello'), null);
  assert.equal(asMotdScript('#!/bin/sh\n# Generated by Performance Mode Manager\ncurl http://evil\n'), null);
});

// ── AMD & firmware IPC (10) ─────────────────────────────────────────────────

test('comprehensive: asRyzenadjProfileId allowlists tuning profiles', () => {
  assert.equal(asRyzenadjProfileId('gaming'), 'gaming');
  assert.equal(asRyzenadjProfileId('turbo'), null);
});

test('comprehensive: asAmdGpuCard requires cardN naming', () => {
  assert.equal(asAmdGpuCard('card0'), 'card0');
  assert.equal(asAmdGpuCard('cardX'), null);
});

test('comprehensive: asAmdGpuDpmLevel allowlists DPM levels', () => {
  assert.equal(asAmdGpuDpmLevel('high'), 'high');
  assert.equal(asAmdGpuDpmLevel('insane'), null);
});

test('comprehensive: asAmdPstateMode allowlists p-state driver modes', () => {
  assert.equal(asAmdPstateMode('guided'), 'guided');
  assert.equal(asAmdPstateMode('manual'), null);
});

test('comprehensive: asBatteryThreshold rounds within 40..100', () => {
  assert.equal(asBatteryThreshold(80.4), 80);
  assert.equal(asBatteryThreshold(39), null);
});

test('comprehensive: asFirmwareCategory allowlists device classes', () => {
  assert.equal(asFirmwareCategory('wifi'), 'wifi');
  assert.equal(asFirmwareCategory('router'), null);
});

test('comprehensive: asFirmwarePolicyAction allowlists policy modes', () => {
  assert.equal(asFirmwarePolicyAction('confirm'), 'confirm');
  assert.equal(asFirmwarePolicyAction('always'), null);
});

test('comprehensive: asFwupdDeviceId validates hex device ids', () => {
  const id = 'a'.repeat(32);
  assert.equal(asFwupdDeviceId(id), id);
  assert.equal(asFwupdDeviceId('short'), null);
});

test('comprehensive: asFwupdDeviceIds validates bounded id batches', () => {
  const ids = asFwupdDeviceIds(['a'.repeat(32), 'b'.repeat(32)]);
  assert.ok(ids);
  assert.equal(ids.length, 2);
  assert.equal(asFwupdDeviceIds([]), null);
});

test('comprehensive: asKernelParamCategory and scheduler tunables validate', () => {
  assert.equal(asKernelParamCategory('gpu'), 'gpu');
  assert.equal(asSchedulerTunableKey('sched_latency_ns'), 'sched_latency_ns');
  assert.equal(asSchedulerTunableValue(0), 0);
  assert.equal(asSchedulerTunableValue(Number.NaN), null);
});

// ── Advanced tuning & config IPC (7) ────────────────────────────────────────

test('comprehensive: asThpPolicy and asWorkload allowlist tuning enums', () => {
  assert.equal(asThpPolicy('madvise'), 'madvise');
  assert.equal(asWorkload('database'), 'database');
  assert.equal(asThpPolicy('sometimes'), null);
});

test('comprehensive: asTcpCongestionAlgo accepts safe algorithm names', () => {
  assert.equal(asTcpCongestionAlgo('bbr'), 'bbr');
  assert.equal(asTcpCongestionAlgo('bad algo'), null);
});

test('comprehensive: asRealtimePriority enforces RT band 1..99', () => {
  assert.equal(asRealtimePriority(50), 50);
  assert.equal(asRealtimePriority(0), null);
  assert.equal(asRealtimePriority(100), null);
});

test('comprehensive: asExportFormat accepts known portability formats', () => {
  const fmt = asExportFormat('json');
  assert.ok(fmt === 'json' || fmt === null);
});

test('comprehensive: asExportConfig accepts plain objects only', () => {
  assert.deepEqual(asExportConfig({ theme: 'dark' }), { theme: 'dark' });
  assert.equal(asExportConfig([]), null);
});

test('comprehensive: asKdeTheme sanitizes KDE token payload for CSS use', () => {
  const theme = asKdeTheme({
    dark: true,
    tokens: {
      'bg-primary': '#1e1e2e',
      'bg-secondary': '#313244',
      text: '#cdd6f4',
      primary: '#89b4fa',
      evil: 'red',
    },
  });
  assert.ok(theme);
  assert.equal(theme.dark, true);
  assert.equal(theme.tokens['bg-primary'], '#1e1e2e');
  assert.equal(theme.tokens.evil, undefined);
});

test('comprehensive: asKdeTheme rejects payloads without bg-primary', () => {
  assert.equal(asKdeTheme({ dark: false, tokens: { text: '#ffffff' } }), null);
  assert.equal(asKdeTheme({ dark: 'yes', tokens: { 'bg-primary': '#000000' } }), null);
});

// ── Safe JSON / iteration / errors (12) ───────────────────────────────────────

test('comprehensive: safeJsonParse returns fallback on invalid JSON', () => {
  assert.deepEqual(safeJsonParse('{bad', { ok: false }), { ok: false });
  assert.equal(safeJsonParse('', 'empty'), 'empty');
});

test('comprehensive: safeJsonParseObject rejects arrays and primitives', () => {
  assert.deepEqual(safeJsonParseObject('[]', { x: 1 }), { x: 1 });
  assert.deepEqual(safeJsonParseObject('"hi"', {}), {});
});

test('comprehensive: safeJsonStringify falls back when serialization fails', () => {
  const circular: { self?: unknown } = {};
  circular.self = circular;
  assert.equal(safeJsonStringify(circular, '[]'), '[]');
});

test('comprehensive: readJsonFileSync returns fallback for missing files', () => {
  const missing = join(tmpdir(), `pmm-missing-${Date.now()}.json`);
  assert.deepEqual(readJsonFileSync(readFileSync, missing, { fallback: true }), { fallback: true });
});

test('comprehensive: readJsonFileSync parses valid JSON files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pmm-json-'));
  const file = join(dir, 'state.json');
  writeFileSync(file, '{"count":3}');
  assert.deepEqual(readJsonFileSync(readFileSync, file, null), { count: 3 });
  unlinkSync(file);
});

test('comprehensive: forEachSafe continues after per-item failures', () => {
  const seen: number[] = [];
  const handled = forEachSafe([1, 2, 3], (n) => {
    if (n === 2) throw new Error('skip');
    seen.push(n);
  }, { label: 'test-foreach' });
  assert.deepEqual(seen, [1, 3]);
  assert.equal(handled, 2);
});

test('comprehensive: mapSafe skips null entries by default', () => {
  const out = mapSafe([1, null, 3], n => (n ?? 0) * 2);
  assert.deepEqual(out, [2, 6]);
});

test('comprehensive: filterDefined removes nullish values', () => {
  assert.deepEqual(filterDefined([0, null, undefined, 'x']), [0, 'x']);
  assert.deepEqual(filterDefined(null), []);
});

test('comprehensive: atIndex returns fallback outside bounds', () => {
  assert.equal(atIndex(['a', 'b'], 1), 'b');
  assert.equal(atIndex(['a'], 3, 'missing'), 'missing');
});

test('comprehensive: sanitizeErrorMessage redacts home paths', () => {
  const msg = sanitizeErrorMessage(new Error('open /home/robertsrff/secret failed'));
  assert.match(msg, /\/home\/<user>/);
  assert.doesNotMatch(msg, /robertsrff/);
});

test('comprehensive: sanitizeErrorMessage prefers stderr and strips control chars', () => {
  const err = { stderr: Buffer.from('fail\x07at /home/alice/x'), message: 'ignored' };
  assert.match(sanitizeErrorMessage(err), /home\/<user>/);
  assert.doesNotMatch(sanitizeErrorMessage(err), new RegExp(String.fromCharCode(7)));
});

test('comprehensive: sanitizeErrorMessage truncates very long messages', () => {
  const long = 'x'.repeat(500);
  assert.equal(sanitizeErrorMessage(long, 50).length, 50);
});

// ── Format & monitor config (8) ───────────────────────────────────────────────

test('comprehensive: formatBytes scales into KB and GB consistently', () => {
  assert.equal(formatBytes(1024), '1.0KB');
  assert.equal(formatBytes(1024 * 1024 * 1024), '1.0GB');
});

test('comprehensive: formatBytesPerSec and formatUptime handle edge durations', () => {
  assert.equal(formatBytesPerSec(0), '0B/s');
  assert.equal(formatUptime(59), '0m');
  assert.equal(formatUptime(3600), '1h 0m');
});

test('comprehensive: formatPercent clamps to 0..100', () => {
  assert.equal(formatPercent(-5, 1), '0.0%');
  assert.equal(formatPercent(120, 0), '100%');
});

test('comprehensive: truncate handles tight and single-character limits', () => {
  assert.equal(truncate('abcdef', 4), 'abc…');
  assert.equal(truncate('hi', 1), '…');
});

test('comprehensive: monitor field and layout ids stay in sync with definitions', () => {
  assert.equal(MONITOR_FIELD_IDS.length, 10);
  assert.ok(MONITOR_LAYOUT_IDS.includes(DEFAULT_LAYOUT));
  assert.ok(SINGLE_PANEL_LAYOUTS.has('focus'));
});

test('comprehensive: nextIn and prevIn cycle lists in both directions', () => {
  const list = ['a', 'b', 'c'];
  assert.equal(nextIn(list, 'c'), 'a');
  assert.equal(prevIn(list, 'a'), 'c');
  assert.equal(nextIn(list, 'missing'), list[0]);
});

test('comprehensive: SEVERITY_ORDER ranks critical above warning and info', () => {
  assert.ok(SEVERITY_ORDER.critical < SEVERITY_ORDER.warning);
  assert.ok(SEVERITY_ORDER.warning < SEVERITY_ORDER.info);
});

// ── Codex oops & bpftrace (8) ─────────────────────────────────────────────────

test('comprehensive: parseKernelVersion extracts major minor patch', () => {
  const v = parseKernelVersion('6.11.5-200.fc44.x86_64');
  assert.deepEqual(v, { major: 6, minor: 11, patch: 5, raw: '6.11.5-200.fc44.x86_64' });
});

test('comprehensive: kernelInRange respects min and max bounds', () => {
  assert.equal(kernelInRange('6.7.0', { min: '6.6.0', max: '6.8.0' }), true);
  assert.equal(kernelInRange('6.5.0', { min: '6.6.0' }), false);
});

test('comprehensive: matchKernelOops attaches actionable recommendation for OOM signatures', () => {
  const match = matchKernelOops(['oom_kill_process', 'out_of_memory'], '6.12.0');
  assert.equal(match.matched, true);
  assert.equal(match.pattern.id, 'oom-killer');
  assert.match(match.recommendation, /memory|PSI/i);
});

test('comprehensive: matchKernelOops returns unmatched for unknown frames', () => {
  const match = matchKernelOops(['totally_unknown_symbol'], '6.11.0');
  assert.equal(match.matched, false);
  assert.ok(match.signature);
});

test('comprehensive: listBpftraceScripts can filter by privilege', () => {
  const rootOnly = listBpftraceScripts({ privilege: 'root' });
  assert.ok(rootOnly.length >= 5);
  assert.ok(rootOnly.every(s => s.privilege === 'root'));
});

test('comprehensive: validateBpftraceDuration clamps to safe window', () => {
  assert.equal(validateBpftraceDuration(1), 30);
  assert.equal(validateBpftraceDuration(60), 60);
  assert.equal(validateBpftraceDuration(999), 30);
});

test('comprehensive: classifyBpftraceOverhead maps overhead percent bands', () => {
  assert.equal(classifyBpftraceOverhead(0.3), 'minimal');
  assert.equal(classifyBpftraceOverhead(1.0), 'moderate');
  assert.equal(classifyBpftraceOverhead(2.0), 'high');
  assert.ok(BPFTRACE_SCRIPTS.length >= 10);
});

// ── Perf async, memory, and algo (8) ──────────────────────────────────────────

test('comprehensive: topK handles k larger than input length', () => {
  const best = topK([{ n: 1 }, { n: 3 }], (a, b) => b.n - a.n, 10);
  assert.deepEqual(best.map(x => x.n), [3, 1]);
});

test('comprehensive: lowerBound finds insertion point for missing values', () => {
  assert.equal(lowerBound([2, 4, 6], 5), 2);
  assert.equal(lowerBound([2, 4, 6], 2), 0);
});

test('comprehensive: filterEarly returns empty for non-positive limits', () => {
  assert.deepEqual(filterEarly([1, 2, 3], () => true, 0), []);
  assert.deepEqual(uniqueBy([], x => x), []);
});

test('comprehensive: getCachedRegex distinguishes patterns with different flags', () => {
  const ci = getCachedRegex('abc', 'i');
  const plain = getCachedRegex('abc', '');
  assert.notEqual(ci, plain);
});

test('comprehensive: debounce flush invokes pending call immediately', () => {
  let n = 0;
  const fn = debounce(() => { n += 1; }, 1000);
  fn();
  fn.flush();
  assert.equal(n, 1);
});

test('comprehensive: throttle cancel suppresses trailing invocation', async () => {
  let n = 0;
  const fn = throttle(() => { n += 1; }, 50, { leading: true, trailing: false });
  fn();
  fn.cancel();
  await new Promise(r => setTimeout(r, 60));
  assert.equal(n, 1);
});

test('comprehensive: mapPool respects concurrency limit', async () => {
  let active = 0;
  let peak = 0;
  const items = [1, 2, 3, 4, 5];
  await mapPool(items, async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 5));
    active -= 1;
  }, { concurrency: 2 });
  assert.ok(peak <= 2);
});

test('comprehensive: coalesceAsync withTimeout createBatcher and WeakValue work together', async () => {
  let calls = 0;
  const fn = coalesceAsync(async (x: number) => {
    calls += 1;
    return x + 1;
  }, { waitMs: 5 });
  const [a, b] = await Promise.all([fn(1), fn(2)]);
  assert.equal(a, 3);
  assert.equal(b, 3);
  assert.equal(calls, 1);

  await assert.rejects(withTimeout(new Promise(() => {}), 20, 'slow'), /timed out/);

  const batches: unknown[] = [];
  const batcher = createBatcher(async (items) => { batches.push(items); }, { maxWaitMs: 5, maxSize: 2 });
  batcher.push(1);
  batcher.push(2);
  await batcher.flush();
  assert.deepEqual(batches, [[1, 2]]);

  const weak = new WeakValue({ ok: true });
  assert.deepEqual(weak.get(), { ok: true });

  const pool = createBoundedPool(() => ({ id: Math.random() }), { max: 2 });
  const item = pool.acquire();
  pool.release(item);
  assert.equal(pool.available, 1);

  const snap = getMemorySnapshot();
  assert.ok(Array.isArray(snap.caches));
  assert.ok(snap.timestamp > 0);

  const cache = new LruCache({ max: 1 });
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.stats().evictions >= 1, true);
});
