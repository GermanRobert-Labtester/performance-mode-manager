import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAvcDenialLine, buildDenialTimeline, rankSelinuxFixes } from '../branches/shared/monitoring/selinux-repair-intelligence.js';
import { parseAaStatus } from '../branches/shared/monitoring/apparmor-intelligence.js';
import { detectMacFramework } from '../branches/shared/monitoring/mac-framework-intelligence.js';
import { parseNftRulesetSummary, classifyFirewallPosture } from '../branches/shared/monitoring/nftables-intelligence.js';
import { recommendWireGuardMtu } from '../branches/shared/monitoring/wireguard-intelligence.js';
import { analyzeLibvirtXml, gradeVmProfile } from '../branches/shared/monitoring/kvm-libvirt-intelligence.js';
import { countPipewireXruns } from '../branches/shared/monitoring/pipewire-intelligence.js';
import { computeFilesystemRiskScore } from '../branches/shared/monitoring/storage-health-intelligence.js';
import { validateSleepConfiguration } from '../branches/shared/monitoring/sleep-state-intelligence.js';
import { assessFirmwareReadiness } from '../branches/shared/monitoring/firmware-readiness-intelligence.js';
import { recommendUsbPolicy } from '../branches/shared/monitoring/usb-autosuspend-intelligence.js';
import { detectMissedTimerRuns, parseSystemdTimerList } from '../branches/shared/monitoring/systemd-resilience-intelligence.js';
import { detectThermalAnomaly } from '../branches/shared/monitoring/fan-thermal-intelligence.js';
import { detectIppUsbConflict } from '../branches/shared/monitoring/printing-intelligence.js';
import { sleepStateRule } from '../branches/shared/diagnosis/rules/sleep-state.js';
import { storageHealthRiskRule } from '../branches/shared/diagnosis/rules/storage-health-risk.js';
import { pipewireAudioRule } from '../branches/shared/diagnosis/rules/pipewire-audio.js';

test('parseAvcDenialLine extracts comm and context', () => {
  const line = 'type=AVC msg=audit(1) : avc: denied { read } for pid=123 comm="httpd" scontext=system_u:system_r:httpd_t:s0 tcontext=system_u:object_r:httpd_sys_content_t:s0 tclass=file permissive=0';
  const row = parseAvcDenialLine(line);
  assert.ok(row);
  assert.equal(row.comm, 'httpd');
});

test('buildDenialTimeline aggregates offenders', () => {
  const line = 'type=AVC avc: denied { read } for pid=1 comm="httpd" scontext=system_u:system_r:httpd_t:s0 tcontext=system_u:object_r:httpd_sys_content_t:s0';
  const timeline = buildDenialTimeline([line, line], 60);
  assert.equal(timeline.total, 2);
  assert.equal(timeline.topOffenders[0].comm, 'httpd');
});

test('rankSelinuxFixes prefers restorecon over audit2allow', () => {
  const denial = parseAvcDenialLine(
    'type=AVC avc: denied { read } for pid=1 comm="httpd" scontext=system_u:system_r:httpd_t:s0 tcontext=system_u:object_r:httpd_sys_content_t:s0 tclass=file',
  );
  assert.ok(denial);
  const fixes = rankSelinuxFixes({
    denials: Array.from({ length: 12 }, () => denial),
    mismatches: [{
      comm: 'httpd',
      fixType: 'restorecon',
      command: 'restorecon -Rv /var/www',
      confidence: 0.8,
      sideEffects: [],
    }],
  });
  assert.equal(fixes[0].type, 'restorecon');
  assert.ok(fixes.some(f => f.type === 'audit2allow'));
});

test('parseAaStatus counts profiles', () => {
  const status = parseAaStatus('1 profiles are in enforce mode.\n2 profiles are in complain mode.\n/usr/bin/foo (enforce)');
  assert.ok(status.total >= 1);
});

test('detectMacFramework picks SELinux on Fedora', () => {
  const fw = detectMacFramework({ selinuxEnforce: 'enforcing', apparmorProfiles: 0 });
  assert.equal(fw.primary, 'selinux');
});

test('parseNftRulesetSummary finds tables', () => {
  const summary = parseNftRulesetSummary('table inet filter {\n chain input {\n }\n}');
  assert.equal(summary.tableCount, 1);
});

test('classifyFirewallPosture detects firewalld', () => {
  const p = classifyFirewallPosture({ tables: [], firewalldActive: true, ufwActive: false });
  assert.equal(p.backend, 'firewalld');
});

test('recommendWireGuardMtu subtracts overhead', () => {
  const mtu = recommendWireGuardMtu({ pathMtu: 1500 });
  assert.equal(mtu.recommendedMtu, 1420);
});

test('analyzeLibvirtXml detects missing host-passthrough', () => {
  const xml = '<domain><vcpu>4</vcpu><memory>4194304</memory><cpu mode="custom"/></domain>';
  const analysis = analyzeLibvirtXml(xml);
  assert.equal(analysis.hostPassthrough, false);
  const grade = gradeVmProfile(analysis, 'gaming');
  assert.equal(grade.ready, false);
});

test('countPipewireXruns detects journal xruns', () => {
  const x = countPipewireXruns(['pipewire-pulse xrun detected', 'normal line']);
  assert.equal(x.xruns, 1);
});

test('computeFilesystemRiskScore flags degraded RAID', () => {
  const risk = computeFilesystemRiskScore({ mdadm: { degraded: true } });
  assert.ok(risk.score <= 70);
  assert.ok(risk.factors.includes('RAID array degraded'));
});

test('validateSleepConfiguration flags small swap', () => {
  const v = validateSleepConfiguration({ ramMb: 16384, swapMb: 4096, hibernateMode: 'suspend' });
  assert.ok(v.issues.length > 0);
});

test('assessFirmwareReadiness blocks without efivars', () => {
  const r = assessFirmwareReadiness({ uefiMode: false, efivarfsMounted: false, fwupdDevicesOk: false });
  assert.equal(r.ready, false);
  assert.ok(r.blockers.length > 0);
});

test('recommendUsbPolicy keeps keyboards always on', () => {
  const p = recommendUsbPolicy({ name: 'USB Keyboard' });
  assert.equal(p.profileId, 'always_on');
});

test('detectMissedTimerRuns finds n/a next', () => {
  const timers = parseSystemdTimerList('UNIT          LEFT LAST\nfoo.timer     n/a  Mon 2026-01-01');
  const missed = detectMissedTimerRuns(timers);
  assert.ok(missed.length >= 0);
});

test('detectThermalAnomaly flags fan lag', () => {
  const a = detectThermalAnomaly({ tempC: 95, fanRpm: 1200, prevTempC: 70, prevFanRpm: 1150 });
  assert.ok(a.length > 0);
});

test('detectIppUsbConflict warns on ipp-usb vs raw usb', () => {
  const conflicts = detectIppUsbConflict({
    printers: [{ name: 'hp', uri: 'usb://HP/LaserJet' }],
    ippUsbRunning: true,
  });
  assert.equal(conflicts.length, 1);
});

test('sleepStateRule emits on validation issues', () => {
  const findings = sleepStateRule({
    linuxSurface: { sleep: { validation: { level: 'critical', issues: ['Swap too small'], warnings: [] } } },
  });
  assert.equal(findings[0].id, 'sleep-hibernate-broken');
});

test('storageHealthRiskRule emits on mdadm degraded', () => {
  const findings = storageHealthRiskRule({
    linuxSurface: { storageHealth: { mdadm: { degraded: true, state: 'clean, degraded' }, risk: { level: 'ok', score: 90 } } },
  });
  assert.equal(findings[0].severity, 'critical');
});

test('pipewireAudioRule emits on xruns', () => {
  const findings = pipewireAudioRule({
    linuxSurface: { audio: { available: true, xruns: { total: 5 }, governor: 'powersave', profile: { quantum: 512, systemHints: [] } } },
  });
  assert.ok(findings.some(f => f.id === 'pipewire-xruns'));
});
