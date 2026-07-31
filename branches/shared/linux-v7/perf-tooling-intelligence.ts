// perf-tooling intelligence — features 11–20.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectPerfToolingIntelligence() {
  try {

  const perf = await cmd('which', ['perf'], 2_000);
  const list = perf ? await cmd('perf', ['list'], 8_000) : null;
  const hotspot = await cmd('which', ['hotspot'], 1500);
  const flame = await cmd('which', ['flamegraph.pl'], 1500) || await cmd('which', ['stackcollapse-perf.pl'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[11] = makeFeature(perf ? 'ok' : 'info', { events: (list ?? '').split('\n').length }, perf ? 'perf stat Dashboard — counters available via perf list' : 'perf not installed', []);
  features[12] = guidanceFeature('info', { cmd: 'perf record -g' }, 'perf record Launcher (guidance; elevated often required)', []);
  features[13] = guidanceFeature('info', { cmd: 'perf report' }, 'perf report Viewer (guidance)', []);
  features[14] = guidanceFeature('info', { cmd: 'perf top' }, 'perf top Monitor (guidance)', []);
  features[15] = guidanceFeature('info', { cmd: 'perf sched latency' }, 'perf sched Analyzer (guidance)', []);
  features[16] = guidanceFeature('info', { cmd: 'perf lock' }, 'perf lock Analyzer (guidance)', []);
  features[17] = guidanceFeature('info', { cmd: 'perf mem record' }, 'perf mem Viewer (guidance)', []);
  features[18] = guidanceFeature('info', { cmd: 'perf trace' }, 'perf trace Frontend (guidance)', []);
  features[19] = makeFeature(flame ? 'ok' : 'info', { flamegraph: Boolean(flame) }, flame ? 'FlameGraph tools present' : 'FlameGraph scripts not found', []);
  features[20] = makeFeature(hotspot ? 'ok' : 'info', { hotspot: Boolean(hotspot) }, hotspot ? 'Hotspot Integration available' : 'hotspot GUI not installed', []);
  return { available: Boolean(perf || hotspot || flame), features };
  } catch {
    return emptyCollector();
  }
}
