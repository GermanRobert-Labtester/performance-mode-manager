import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseHardwareInventory,
  pruneDracutModules,
  generateOptimizedDracutConf,
  adviseHostonlyMode,
  buildCompressionPareto,
  parseMicrocodeStatus,
} from '../branches/shared/monitoring/boot-optimization-intelligence.js';
import { BootOptimizationService } from '../branches/shared/monitoring/boot-optimization-service.js';

test('parseHardwareInventory detects NVMe laptop profile', () => {
  const profile = parseHardwareInventory({
    lspci: 'NVMe controller',
    mounts: '/dev/nvme0n1p2 / ext4 rw 0 0',
    cpuInfo: 'AuthenticAMD',
    dmi: { chassis_type: 'Notebook', product_name: 'IdeaPad' },
  });
  assert.equal(profile.hasNvme, true);
  assert.equal(profile.isLaptop, true);
  assert.equal(profile.rootFs, 'ext4');
});

test('pruneDracutModules omits network stack when no NIC', () => {
  const omit = pruneDracutModules({ hasEthernet: false, hasWifi: false, hasBtrfs: false, hasNvme: true });
  assert.ok(omit.includes('nfs'));
  assert.ok(omit.includes('btrfs'));
});

test('generateOptimizedDracutConf includes omit_dracutmodules', () => {
  const conf = generateOptimizedDracutConf({ hasNvme: true, hasAmdCpu: true, hasEthernet: true });
  assert.match(conf, /omit_dracutmodules/);
  assert.match(conf, /early_microcode=yes/);
});

test('generateOptimizedDracutConf normalizes mode and rejects injected compression', () => {
  const conf = generateOptimizedDracutConf(
    { hasNvme: true },
    { hostonlyMode: 'yes', compress: 'zstd -15"\nevil="yes' },
  );
  assert.match(conf, /hostonly_mode="sloppy"/);
  assert.match(conf, /compress="zstd -15"/);
  assert.doesNotMatch(conf, /evil=/);
});

test('adviseHostonlyMode recommends strict for laptop NVMe', () => {
  const advice = adviseHostonlyMode({ isLaptop: true, hasNvme: true });
  assert.match(advice.recommendation, /strict/);
  assert.equal(advice.fallbackGeneric, true);
});

test('buildCompressionPareto prefers fast decompress on NVMe', () => {
  const pareto = buildCompressionPareto({ initrdSizeMb: 50, initrdTimeSec: 1.0, hasNvme: true });
  assert.ok(pareto.recommended);
  assert.ok(pareto.points.length >= 4);
});

test('parseMicrocodeStatus flags missing early microcode', () => {
  const status = parseMicrocodeStatus({ ucodeConfText: '', amdUcodePresent: false });
  assert.equal(status.ok, false);
  assert.ok(status.issues.length > 0);
});

test('BootOptimizationService skips lspci when the binary is not available', async () => {
  const commands: string[] = [];
  // Inject a probe that always reports missing tools. commandAvailable will
  // still try a PATH walk first (L-10); force the availability result by
  // wrapping: only allow non-lspci reads after an explicit false probe path.
  const service = new BootOptimizationService(async (command) => {
    commands.push(command);
    if (command === 'lspci') {
      throw new Error('lspci must not run when unavailable');
    }
    if (command === 'which' || command === 'sh') {
      throw new Error('not installed');
    }
    // mounts / cpuinfo style reads may still run via other paths
    return { stdout: '', stderr: '' };
  });
  // Override commandAvailable behaviour by making PATH-miss + exec fail for lspci:
  // temporarily clear PATH so the walk fails, then restore.
  const prevPath = process.env.PATH;
  process.env.PATH = '';
  try {
    await service.collectHardware();
  } finally {
    process.env.PATH = prevPath;
  }
  assert.ok(!commands.includes('lspci'), 'must not exec lspci when unavailable');
});
