// Memory compression intelligence — features 59–68 (zram, zswap, swap, oom_score_adj).
// Async collectors extracted from memory-compression-intelligence.ts.
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseZramctlOutput,
  parseProcSwaps,
  detectZswapZramConflict,
} from '../monitoring/memory-intelligence.js';
import {
  parseZswapParameters,
  scoreZramEffectiveness,
  sampleProcessOomRows,
} from './memory-compression-pure.js';

export { sampleProcessOomRows };

export async function inspectZramDevices() {
  const zramText = await cmd('zramctl', []);
  const devices = parseZramctlOutput(zramText ?? '');
  const available = zramText != null;
  return {
    available,
    features: {
      59: makeFeature(
        available ? (devices.length ? 'ok' : 'info') : 'unavailable',
        { devices, deviceCount: devices.length },
        available
          ? devices.length
            ? `${devices.length} zram device(s): ${devices.map(d => d.name).join(', ')}`
            : 'zramctl available but no active zram devices'
          : 'zramctl not available',
        devices.length === 0 ? ['Enable zram-generator or create zram devices for compressed swap'] : [],
      ),
    },
  };
}

export async function analyzeZramCompression() {
  const devices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const effectiveness = scoreZramEffectiveness(devices);
  const available = devices.length > 0;
  return {
    available,
    features: {
      60: makeFeature(
        available ? (effectiveness.level === 'warning' ? 'warning' : 'ok') : 'unavailable',
        effectiveness,
        available
          ? `zram avg compression ratio ${effectiveness.avgCompRatio?.toFixed?.(2) ?? 'n/a'} across ${effectiveness.deviceCount} device(s)`
          : 'No zram devices to analyze',
        effectiveness.level === 'warning'
          ? ['Low zram ratio — consider zstd or larger zram backing size']
          : [],
      ),
    },
  };
}

export async function detectZswapZramConflictFeature() {
  const zramDevices = parseZramctlOutput(await cmd('zramctl', []) ?? '');
  const zswapEnabled = (await readSys('/sys/module/zswap/parameters/enabled')) === 'Y';
  const swaps = parseProcSwaps(await readSys('/proc/swaps'));
  const conflict = detectZswapZramConflict({ zramActive: zramDevices.length > 0, zswapEnabled, swapEntries: swaps });
  const available = zswapEnabled || zramDevices.length > 0 || swaps.length > 0;
  return {
    available,
    features: {
      61: makeFeature(
        available ? (conflict.conflict ? 'warning' : 'ok') : 'unavailable',
        conflict,
        conflict.conflict
          ? 'zswap and zram are both active — competing swap layers'
          : available ? 'No zswap/zram conflict detected' : 'Swap compression layers unavailable',
        conflict.conflict
          ? ['Disable zswap when using zram as the primary swap layer (guidance only)']
          : [],
      ),
    },
  };
}

export async function inspectZswapState() {
  const params = parseZswapParameters({
    enabled: await readSys('/sys/module/zswap/parameters/enabled'),
    maxPoolPercent: await readSys('/sys/module/zswap/parameters/max_pool_percent'),
    compressor: await readSys('/sys/module/zswap/parameters/compressor'),
    zpool: await readSys('/sys/module/zswap/parameters/zpool'),
  });
  const available = params.enabled != null || params.maxPoolPercent != null;
  const highPool = Number.isFinite(params.maxPoolPercent) && params.maxPoolPercent > 50;
  return {
    available,
    features: {
      62: makeFeature(
        available ? (highPool ? 'warning' : 'ok') : 'unavailable',
        params,
        available
          ? `zswap enabled=${params.enabled}; max_pool_percent=${params.maxPoolPercent ?? 'n/a'}`
          : 'zswap sysfs parameters unavailable',
        highPool ? ['Lower zswap max_pool_percent to avoid retaining too much compressed data in RAM'] : [],
      ),
    },
  };
}

export async function inventorySwapLayers() {
  const swaps = parseProcSwaps(await readSys('/proc/swaps'));
  const meminfo = await readSys('/proc/meminfo');
  const swapTotalKb = Number.parseInt(/SwapTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10);
  const available = swaps.length > 0 || meminfo != null;
  const zramSwap = swaps.filter(s => s.isZram);
  return {
    available,
    features: {
      63: makeFeature(
        available ? 'ok' : 'unavailable',
        { swaps, swapTotalMb: Math.round(swapTotalKb / 1024), zramSwapCount: zramSwap.length },
        available
          ? `${swaps.length} swap entries (${zramSwap.length} zram); total ${Math.round(swapTotalKb / 1024)} MB`
          : 'Could not read /proc/swaps',
        swaps.length === 0 ? ['No swap configured — consider zram on memory-constrained hosts'] : [],
      ),
    },
  };
}

export {
  adviseSwappiness,
  adviseZramVmTuning,
  inspectOomScoreAdj,
  monitorOomKillTimeline,
  adviseOomProtection,
} from './memory-compression-collectors-part2.js';
