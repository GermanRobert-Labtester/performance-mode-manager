import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseOomJournalLine,
  parseHungTaskLine,
  parseProcIonice,
  parseIoniceCommandOutput,
  matchPriorityRule,
  analyzeProcessPriorities,
  parseCpuidleStates,
  detectPowerDaemonConflicts,
  parseProcInterrupts,
  classifySchedulerImplementation,
  recommendWatchdogProfile,
  SCHEDULER_PRESETS,
} from '../branches/shared/monitoring/desktop-stability-intelligence.js';

test('parseOomJournalLine extracts killed process', () => {
  const ev = parseOomJournalLine('Killed process 1234 (firefox) total-vm:...');
  assert.equal(ev?.pid, 1234);
  assert.equal(ev?.comm, 'firefox');
});

test('parseHungTaskLine parses blocked task', () => {
  const t = parseHungTaskLine('task firefox:1234 blocked for more than 120 seconds');
  assert.equal(t?.comm, 'firefox');
  assert.equal(t?.pid, 1234);
  assert.equal(t?.seconds, 120);
});

test('parseProcIonice decodes I/O class', () => {
  const io = parseProcIonice(1, String((2 << 13) | 4));
  assert.equal(io.className, 'Best-Effort');
  assert.equal(io.level, 4);
});

test('parseIoniceCommandOutput decodes the real ionice CLI format', () => {
  const io = parseIoniceCommandOutput('best-effort: prio 4');
  assert.ok('className' in io, 'expected a parsed ionice class');
  assert.equal(io.className, 'Best-Effort');
  assert.equal(io.level, 4);
});

test('matchPriorityRule finds PipeWire audio rule', () => {
  const rule = matchPriorityRule('pipewire');
  assert.equal(rule?.nice, -10);
});

test('analyzeProcessPriorities flags nice mismatch', () => {
  const rows = analyzeProcessPriorities([{ pid: 1, name: 'kwin_wayland', nice: 0, ioPriority: '4' }]);
  assert.ok(rows[0]?.mismatch);
});

test('parseCpuidleStates computes residency', () => {
  const states = parseCpuidleStates([
    { name: 'C0', timeUs: 100 },
    { name: 'C6', timeUs: 900 },
  ]);
  assert.ok((states.find(s => s.name === 'C6')?.residencyPct ?? 0) > 80);
});

test('detectPowerDaemonConflicts finds TLP + PPD', () => {
  const audit = detectPowerDaemonConflicts([
    { name: 'tlp', active: true },
    { name: 'power-profiles-daemon', active: true },
  ]);
  assert.ok(audit.conflicts.length > 0);
  assert.equal(audit.conflicts.length, 1);
});

test('recommendWatchdogProfile differs for VM workload', () => {
  const desktop = recommendWatchdogProfile('desktop');
  const vm = recommendWatchdogProfile('vm');
  const dSoft = desktop.find(r => r.key === 'softlockup_panic');
  const vSoft = vm.find(r => r.key === 'softlockup_panic');
  assert.equal(dSoft?.recommended, 1);
  assert.equal(vSoft?.recommended, 0);
});

test('parseCpuidleStates normalizes malformed and negative residency counters', () => {
  const states = parseCpuidleStates([
    { name: 'C1', timeUs: 'not-a-number' },
    { name: 'C6', timeUs: -10 },
  ]);
  assert.deepEqual(states.map(state => state.residencyPct), [0, 0]);
});

test('parseProcInterrupts sums per-CPU counters and retains the device label', () => {
  const rows = parseProcInterrupts(`           CPU0       CPU1
  16:         10         20  IO-APIC  16-fasteoi   i2c_designware.0
 NMI:          2          3  Non-maskable interrupts`);
  assert.equal(rows[0]?.delta, 30);
  assert.match(rows[0]?.label ?? '', /i2c_designware/);
  assert.equal(rows[1]?.delta, 5);
});

test('classifySchedulerImplementation identifies the EEVDF kernel boundary', () => {
  assert.equal(classifySchedulerImplementation('6.5.13'), 'CFS');
  assert.equal(classifySchedulerImplementation('6.6.0-arch1'), 'EEVDF (6.6+)');
});

test('SCHEDULER_PRESETS include zen-desktop', () => {
  assert.ok(SCHEDULER_PRESETS['zen-desktop'].values.sched_latency_ns < SCHEDULER_PRESETS.balanced.values.sched_latency_ns);
});
