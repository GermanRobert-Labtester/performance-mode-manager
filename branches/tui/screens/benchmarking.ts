// TUI screens for benchmarking and verification cluster.

import benchmarkService from '../../shared/reporting/benchmark-service.js';
import tuning from '../../shared/tuning/tuning-service.js';

export const showBenchmarkingMixin = {
  async benchmarkQuick() {
    console.log('\n⚡ Quick benchmark\n');
    const run = await benchmarkService.runQuickSuite('tui-quick');
    console.log(`  Score: ${run.compositeScore ?? run.score ?? 'n/a'}`);
    if (run.suite?.cpu?.compositeOpsPerSec != null) {
      console.log(`  CPU:   ${Math.round(run.suite.cpu.compositeOpsPerSec)} ops/s`);
    }
    if (run.comparison && 'verdict' in run.comparison && typeof run.comparison.verdict === 'string') {
      console.log(`  Verdict: ${run.comparison.verdict}`);
    }
    await this.pause();
  },

  async benchmarkFull() {
    console.log('\n📊 Full benchmark suite (may take a minute)\n');
    const run = await benchmarkService.runFullSuite('tui-full', { skipSlow: false });
    const s = run.suite ?? {};
    console.log(`  Composite: ${run.compositeScore ?? 'n/a'}`);
    if (typeof s.memory?.throughput?.mibPerSec === 'number') console.log(`  Memory: ${s.memory.throughput.mibPerSec.toFixed(1)} MiB/s`);
    if (typeof s.network?.meanLatencyMs === 'number') console.log(`  Network: ${s.network.meanLatencyMs.toFixed(1)} ms avg`);
    if (typeof s.storage?.readBwMib === 'number') console.log(`  Storage read: ${s.storage.readBwMib.toFixed(1)} MiB/s`);
    await this.pause();
  },

  async benchmarkThermalSoak() {
    console.log('\n🌡 Thermal soak benchmark\n');
    const run = await benchmarkService.runThermalSoak({ soakDurationMs: 10_000 });
    console.log(`  Initial: ${run.initialScore ?? 'n/a'}`);
    console.log(`  Post-soak: ${run.postScore ?? 'n/a'}`);
    console.log(`  Delta: ${run.deltaPct != null ? `${run.deltaPct.toFixed(1)}%` : 'n/a'}`);
    console.log(`  ${run.message ?? ''}`);
    await this.pause();
  },

  async benchmarkProfileAb() {
    console.log('\n🔁 Profile A/B benchmark\n');
    const result = await benchmarkService.runProfileAb({
      profiles: ['balanced', 'performance'],
      runsPerProfile: 2,
      switchProfileFn: async key => tuning.applyProfile(key),
    });
    if (!result.ok) {
      console.log(`  ${result.error ?? 'failed'}`);
    } else {
      console.log(`  Winner: ${result.winner ?? 'n/a'}`);
      console.log(`  Verdict: ${result.verdict?.verdict ?? 'n/a'}`);
      result.profileStats?.forEach(row => {
        console.log(`  ${row.profile}: mean ${row.mean != null ? row.mean.toFixed(1) : 'n/a'} (${row.count} runs)`);
      });
    }
    await this.pause();
  },

  async benchmarkVerify() {
    console.log('\n✅ Verification benchmark\n');
    const run = await benchmarkService.runVerificationSuite('tui-verify');
    console.log(`  Score: ${run.compositeScore ?? 'n/a'}`);
    if (typeof run.suite?.thermalSoak?.deltaPct === 'number') {
      console.log(`  Thermal soak delta: ${run.suite.thermalSoak.deltaPct.toFixed(1)}%`);
    }
    if (run.comparison?.message) console.log(`  ${run.comparison.message}`);
    await this.pause();
  },
};
