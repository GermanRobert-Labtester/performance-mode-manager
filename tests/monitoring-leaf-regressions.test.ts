import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateBatteryWear,
  parseBacklightLevels,
} from '../branches/shared/monitoring/laptop-power-intelligence.js';
import {
  buildUdevRule,
  parseUsbDevicePower,
} from '../branches/shared/monitoring/usb-autosuspend-intelligence.js';
import {
  buildAppArmorDenialTimeline,
  rankAppArmorFixes,
} from '../branches/shared/monitoring/apparmor-intelligence.js';
import {
  analyzeLibvirtXml,
  gradeVmProfile,
} from '../branches/shared/monitoring/kvm-libvirt-intelligence.js';
import { parseNvmeSmartLog } from '../branches/shared/monitoring/storage-health-intelligence.js';
import { parsePwDumpNodes } from '../branches/shared/monitoring/pipewire-intelligence.js';
import { parseRpsConfig } from '../branches/shared/monitoring/network-stack-extended-intelligence.js';
import { buildFanCurvePoints } from '../branches/shared/monitoring/fan-thermal-intelligence.js';
import { matchLogPatterns } from '../branches/shared/monitoring/log-pattern-analyzer.js';
import {
  matchHardwareEvent,
  summarizeHardwarePolicies,
} from '../branches/shared/monitoring/hardware-policy-intelligence.js';
import {
  analyzeWatchdogCoverage,
  parseSystemdTimerList,
  parseUnitWatchdogProps,
} from '../branches/shared/monitoring/systemd-resilience-intelligence.js';
import {
  detectContextMismatches,
  parseAvcDenialLine,
} from '../branches/shared/monitoring/selinux-repair-intelligence.js';
import {
  parseCapabilityHex,
  parseLuksDump,
  parseTpm2PcrRead,
  suggestModuleBlacklist,
} from '../branches/shared/monitoring/security-extended-intelligence.js';
import { verifyResumeKernelParams } from '../branches/shared/monitoring/sleep-state-intelligence.js';

test('battery wear above fifty percent is critical', () => {
  assert.equal(estimateBatteryWear({ fullChargeMah: 4000, designMah: 10_000 }).level, 'critical');
});

test('backlight parser accepts a plain sysfs brightness value', () => {
  assert.deepEqual(parseBacklightLevels('1200\n'), {
    current: 1200,
    max: null,
    percent: null,
  });
});

test('USB udev rules refuse malformed vendor and product identifiers', () => {
  const device = parseUsbDevicePower({
    name: 'storage',
    vendor: '1234", RUN+="evil',
    product: '5678',
    control: 'auto',
  });
  const result = buildUdevRule(device, 'suspend_5m');
  assert.match(result.rule, /idVendor}=="\?\?\?\?"/);
  assert.doesNotMatch(result.rule, /RUN/);
});

test('AppArmor fix ranking consumes the object rows produced by its timeline', () => {
  const line = 'type=1400 apparmor="DENIED" operation="open" profile="snap.foo" name="/tmp/x"';
  const timeline = buildAppArmorDenialTimeline([line, line]);
  const fixes = rankAppArmorFixes({ timeline });
  assert.equal(fixes[0]?.id, 'aa-train-snap.foo');
});

test('NVMe SMART critical warnings accept hexadecimal digits', () => {
  assert.equal(parseNvmeSmartLog('critical_warning : 0x0a').criticalWarning, 10);
});

test('an empty vCPU pin set does not satisfy an NFV profile requirement', () => {
  const analysis = analyzeLibvirtXml('<domain><vcpu>4</vcpu><cpu mode="host-passthrough"/></domain>');
  assert.equal(gradeVmProfile(analysis, 'nfv').ready, false);
});

test('malformed PipeWire info containers fail closed', () => {
  assert.deepEqual(parsePwDumpNodes({ info: { props: {} } }), []);
});

test('RPS enabled is always boolean and defaults false', () => {
  assert.deepEqual(parseRpsConfig(undefined), {
    mask: '0',
    enabled: false,
    hint: 'Set rps_cpus to spread RX processing across cores on multi-queue NICs.',
  });
});

test('balanced fan curves no longer silently reuse the quiet curve', () => {
  assert.notDeepEqual(buildFanCurvePoints('balanced'), buildFanCurvePoints('quiet'));
});

test('log pattern matching ignores malformed event message values', () => {
  assert.deepEqual(matchLogPatterns([{ message: 42 }, null]), []);
});

test('hardware policy summaries recognize matched profile ids', () => {
  const matches = matchHardwareEvent('usb-dock connected');
  assert.equal(summarizeHardwarePolicies(matches).dockRules, 1);
});

test('systemd timer parsing follows the canonical fixed-width column order', () => {
  const header = [
    'NEXT'.padEnd(28),
    'LEFT'.padEnd(13),
    'LAST'.padEnd(28),
    'PASSED'.padEnd(13),
    'UNIT'.padEnd(29),
    'ACTIVATES',
  ].join('');
  const row = [
    'n/a'.padEnd(28),
    'n/a'.padEnd(13),
    'Fri 2026-07-17 08:00:00'.padEnd(28),
    '1 day ago'.padEnd(13),
    'pmm-maintenance.timer'.padEnd(29),
    'pmm-maintenance.service',
  ].join('');
  const timers = parseSystemdTimerList(`${header}\n${row}\n1 timers listed.`);
  assert.equal(timers[0]?.unit, 'pmm-maintenance.timer');
  assert.equal(timers[0]?.missed, true);
});

test('systemd watchdog parsing recognizes USec property names and duration units', () => {
  const properties = parseUnitWatchdogProps([
    'WatchdogUSec=30s',
    'RuntimeWatchdogUSec=2min',
    'Restart=on-failure',
    'RestartUSec=5s',
  ].join('\n'));
  assert.equal(properties.watchdogSec, 30);
  assert.equal(properties.runtimeWatchdogSec, 120);
  assert.equal(analyzeWatchdogCoverage([{ name: 'demo.service', ...properties, longRunning: true }]).covered, 1);
});

test('SELinux file-class denials expose permissions and context mismatches', () => {
  const denial = parseAvcDenialLine(
    'type=AVC avc: denied { read open } for pid=7 comm="demo" scontext=a:b:demo_t:s0 tcontext=a:b:content_t:s0 tclass=file',
  );
  assert.equal(denial?.perm, 'read open');
  assert.equal(denial?.tclass, 'file');
  assert.equal(detectContextMismatches({ denials: denial ? [denial] : [] }).length, 1);
});

test('extended security parsers fail closed and preserve current Linux output shapes', () => {
  assert.deepEqual(parseCapabilityHex('not-hex'), []);
  assert.equal(parseCapabilityHex('0000010000000000').includes('CAP_40'), true);
  assert.equal(parseLuksDump('Version: 2\nKeyslots:\n  0: luks2\n  1: luks2\n').keyslots, 2);
  assert.equal(parseTpm2PcrRead('  7 : 0xAABBCCDD\n').pcrs[0]?.value, 'AABBCCDD');
  assert.deepEqual(suggestModuleBlacklist(['safe_mod', 'bad\ninstall evil']).map(row => row.module), ['safe_mod']);
});

test('resume UUID matching always returns a boolean', () => {
  assert.equal(verifyResumeKernelParams({ cmdlineResumeUuid: null, activeSwapUuid: null }).match, false);
});
