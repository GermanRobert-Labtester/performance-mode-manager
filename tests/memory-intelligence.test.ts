import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseZramctlOutput,
  parseSizeToken,
  parseProcSwaps,
  parseMemoryPsi,
  detectZswapZramConflict,
  zramVmTuningRecommendation,
  classifyMemoryPressure,
} from '../branches/shared/monitoring/memory-intelligence.js';

const SAMPLE_ZRAM = `NAME       DISKSIZE  DATA  COMPR ALGORITHM STREAMS ZERO-PAGES  TOTAL MEM-LIMIT MEM-USED MIGRATED COMP-RATIO MOUNTPOINT
/dev/zram0       8G  3.3G 831.7M zstd                   13635 853.1M        0B     2.2G     1.5M     3.9313 [SWAP]`;

test('parseZramctlOutput extracts compression metrics', () => {
  const devices = parseZramctlOutput(SAMPLE_ZRAM);
  assert.equal(devices.length, 1);
  assert.equal(devices[0]?.algorithm, 'zstd');
  assert.ok((devices[0]?.compRatio ?? 0) > 3);
  assert.ok((devices[0]?.memorySavedBytes ?? 0) > 0);
  assert.equal(
    devices[0]?.memorySavedBytes,
    (parseSizeToken('3.3G') ?? 0) - (parseSizeToken('831.7M') ?? 0),
  );
});

test('parseZramctlOutput supports the default compact column layout', () => {
  const devices = parseZramctlOutput(
    'NAME ALGORITHM DISKSIZE DATA COMPR TOTAL STREAMS MOUNTPOINT\n'
      + '/dev/zram0 zstd 4G 1G 256M 300M 4 [SWAP]',
  );
  assert.equal(devices[0]?.algorithm, 'zstd');
  assert.equal(devices[0]?.diskBytes, 4 * 1024 ** 3);
  assert.equal(devices[0]?.compRatio, null);
});

test('parseSizeToken accepts IEC unit spelling and rejects malformed decimals', () => {
  assert.equal(parseSizeToken('2MiB'), 2 * 1024 ** 2);
  assert.equal(parseSizeToken('1.2.3G'), null);
});

test('detectZswapZramConflict flags competing swap layers', () => {
  const conflict = detectZswapZramConflict({
    zramActive: true,
    zswapEnabled: true,
    swapEntries: [{ isZram: true }],
  });
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.recommendation, 'disable-zswap');
});

test('zramVmTuningRecommendation suggests zram-optimal vm settings', () => {
  const rec = zramVmTuningRecommendation({ zramActive: true, swappiness: 60, pageCluster: 3 });
  assert.equal(rec?.issues.length, 2);
  assert.equal(rec?.issues[0]?.recommended, 180);
  assert.equal(rec?.issues[1]?.recommended, 0);
});

test('parseMemoryPsi and classifyMemoryPressure detect warnings', () => {
  const psi = parseMemoryPsi('some avg10=30.00 avg60=10.00\nfull avg10=5.00 avg60=2.00');
  const pressure = classifyMemoryPressure(psi);
  assert.equal(pressure.level, 'warning');
  assert.ok(pressure.suggestions.length > 0);
});

test('parseProcSwaps marks zram entries', () => {
  const swaps = parseProcSwaps('Filename\tType\tSize\tUsed\tPriority\n/dev/zram0\tpartition\t8388604\t3640988\t100');
  assert.equal(swaps[0]?.isZram, true);
});
