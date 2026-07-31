import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseRyzenAdjInfo,
  buildRyzenadjCliArgs,
  detectApuScenario,
  parseAmdPstateStatus,
  parseRocmSmiSections,
  classifyAmdCpuFamily,
  compareFirmwareOnDisk,
  lookupAgesaIssues,
  summarizeInfinityFabric,
  parseAmdctlList,
} from '../branches/shared/monitoring/amd-intelligence.js';

const SAMPLE_RYZENADJ = `CPU Family: Renoir
STAPM LIMIT: 25000
STAPM VALUE: 18000
PPT LIMIT FAST: 25000
PPT VALUE FAST: 12000
TCTL LIMIT: 95
TCTL VALUE: 72
Infinity Fabric Frequency: 1600
Memory Clock: 1600`;

test('parseRyzenAdjInfo extracts STAPM and tCTL fields', () => {
  const info = parseRyzenAdjInfo(SAMPLE_RYZENADJ);
  assert.equal(info.cpuFamily, 'Renoir');
  assert.equal(info.stapmLimitMw, 25000);
  assert.equal(info.tctlLimitC, 95);
  assert.equal(info.infinityFabricMhz, 1600);
});

test('buildRyzenadjCliArgs builds safe limit arguments', () => {
  const args = buildRyzenadjCliArgs({
    stapmMw: 25_000,
    fastLimitMw: 25_000,
    slowLimitMw: 20_000,
    tctlC: 95,
  });
  assert.ok(args);
  assert.ok(args.includes('--stapm-limit=25000'));
  assert.ok(args.includes('--tctl-temp=95'));
});

test('detectApuScenario picks gaming when lutris is running', () => {
  const scenario = detectApuScenario([{ name: 'lutris' }], { onBattery: false });
  assert.equal(scenario.profileId, 'gaming');
});

test('detectApuScenario picks battery on AC-light browser use', () => {
  const scenario = detectApuScenario([{ name: 'firefox' }], { onBattery: true });
  assert.equal(scenario.profileId, 'battery');
});

test('classifyAmdCpuFamily detects Barcelo APU', () => {
  const hw = classifyAmdCpuFamily('AMD Ryzen 7 5825U with Radeon Graphics Barcelo');
  assert.equal(hw.family, 'apu');
  assert.equal(hw.apu, true);
});

test('parseRocmSmiSections parses rocm-smi sections', () => {
  const parsed = parseRocmSmiSections(`Temperature\nGPU[0]: Temperature (Sensor edge) (C): 48.0\n
Power Consumption\nGPU[0]: Current Socket Graphics Package Power (W): 8.0\n
% time GPU is busy\nGPU[0]: GPU use (%): 15\n
Current Memory Use\nGPU[0]: GPU Memory Allocated (VRAM%): 88`);
  assert.equal(parsed.edgeTempC, 48);
  assert.equal(parsed.powerW, 8);
  assert.equal(parsed.gpuUsePct, 15);
  assert.equal(parsed.vramPct, 88);
});

test('ROCm and amdctl parsers reject missing or malformed numeric metrics', () => {
  assert.equal(parseRocmSmiSections('Temperature unavailable').edgeTempC, null);
  assert.deepEqual(parseAmdctlList('P0 nope 12 3200\nP1 10 11 2800'), [
    { state: 'P1', fid: 10, vid: 11, frequencyMhz: 2800 },
  ]);
});

test('compareFirmwareOnDisk reports pending blobs heuristically', () => {
  const compare = compareFirmwareOnDisk(['renoir_gpu_info.bin'], ['renoir_gpu_info.bin', 'new_blob.bin']);
  assert.ok(compare.pendingReboot.includes('new_blob.bin'));
});

test('lookupAgesaIssues matches known regression patterns', () => {
  const issues = lookupAgesaIssues('ComboPI 1.2.0.3');
  assert.ok(issues.length > 0);
});

test('summarizeInfinityFabric notes CCD topology', () => {
  const summary = summarizeInfinityFabric({ infinityFabricMhz: 1800, memoryClockMhz: 1600 }, { ccds: 2 });
  assert.equal(summary.infinityFabricMhz, 1800);
  assert.ok(summary.notes.some(n => /CCD/i.test(n)));
});

test('parseAmdPstateStatus normalizes driver status', () => {
  assert.equal(parseAmdPstateStatus('active\n'), 'active');
});
