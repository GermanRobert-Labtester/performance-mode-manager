// GPU metric readers.
import { MonitorMetricsPower } from './monitor-metrics-power.js';
import {
  DRM_ENGINE_PATTERN,
  readSysFile,
  settleReader,
  type GpuSource,
} from './monitor-metrics-shared.js';
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import { sumDrmEngineNs } from './monitor-power-helpers.js';
import { warn as logWarn } from '../log.js';
import { computeGpuBusyPercents, estimateProcessPower, type EngineTimeMap } from './process-power-estimate.js';

export class MonitorMetricsGpu extends MonitorMetricsPower {
  async findGpuSource(): Promise<GpuSource | null> {
    // NVIDIA exposes utilization through nvidia-smi; AMD/Intel expose sysfs
    // percentages. Keep every source so hybrid and multi-GPU systems report
    // the busiest device rather than whichever card happened to be first.
    const source: GpuSource = { nvidia: false, paths: [] };
    try {
      await execFileAsync('nvidia-smi', ['-L'], { timeout: 2000 });
      source.nvidia = true;
    } catch (e) { /* no NVIDIA driver */ }
    try {
      const cards = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of cards) {
        const gpuPath = `/sys/class/drm/${card}/device/gpu_busy_percent`;
        try {
          await fs.access(gpuPath);
          source.paths.push(gpuPath);
        } catch (e) { /* this card has no busy metric */ }
      }
    } catch (e) {
      // Fail soft: GPU busy% degrades to nvidia-only or 0, but keep a debug trail.
      logWarn(
        'GPU DRM enumeration failed:',
        e instanceof Error ? e.message : String(e),
      );
    }
    return source.nvidia || source.paths.length > 0 ? source : null;
  }
  async readGpuUsage() {
    if (this.gpuSource === undefined) {
      this.gpuSource = await this.findGpuSource();
    }
    if (!this.gpuSource) return 0;
    const values: number[] = [];
    if (this.gpuSource.nvidia) {
      try {
        const { stdout } = await execFileAsync('nvidia-smi', [
          '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'
        ], { timeout: 2000 });
        values.push(...stdout.trim().split('\n').map(Number).filter(Number.isFinite));
      } catch {
        this.gpuSource.nvidia = false;
      }
    }
    const survivingPaths: string[] = [];
    for (const gpuPath of this.gpuSource.paths) {
      try {
        const value = parseInt(await readSysFile(gpuPath), 10);
        if (Number.isFinite(value)) values.push(value);
        survivingPaths.push(gpuPath);
      } catch {
        // A hot-unplugged device is removed from the cache below.
      }
    }
    this.gpuSource.paths = survivingPaths;
    if (!this.gpuSource.nvidia && survivingPaths.length === 0) {
      // Hot-unplugged GPUs and restarted drivers should be re-probed rather
      // than remaining stuck at zero for the rest of the app session.
      this.gpuSource = undefined;
    }
    return values.length ? Math.max(...values) : 0;
  }
  async findGpuPowerPath(): Promise<string | null> {
    // Mirrors findGpuSource(): AMD/Intel expose GPU-specific power via a
    // hwmon child of the DRM device node. Not every GPU has one.
    try {
      const cards = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of cards) {
        const hwmonBase = `/sys/class/drm/${card}/device/hwmon`;
        let hwmons: string[];
        try {
          hwmons = await fs.readdir(hwmonBase);
        } catch (e) {
          continue;
        }
        for (const hwmon of hwmons) {
          const candidate = `${hwmonBase}/${hwmon}/power1_input`;
          try {
            await fs.access(candidate);
            return candidate;
          } catch (e) { /* this hwmon has no power1_input */ }
        }
      }
    } catch (e) { /* no drm class at all */ }
    return null;
  }
  async readGpuPowerWatts() {
    if (this.gpuPowerPath === undefined) {
      this.gpuPowerPath = await this.findGpuPowerPath();
    }
    if (!this.gpuPowerPath) return 0;
    try {
      const uw = parseInt(await readSysFile(this.gpuPowerPath), 10);
      return Number.isFinite(uw) ? uw / 1e6 : 0;
    } catch (e) {
      // Hot-unplugged/driver reload — re-probe next call rather than
      // sticking at 0 for the rest of the app session.
      this.gpuPowerPath = undefined;
      return 0;
    }
  }
  async sampleOneGpuEngine(safePid: number): Promise<number | null> {
    const fdDir = `/proc/${safePid}/fdinfo`;
    let entries: string[];
    try {
      entries = await fs.readdir(fdDir);
    } catch {
      return null;
    }
    const { totalNs, sawDrmClient } = await sumDrmEngineNs(
      entries,
      async (fd) => {
        try { return await readSysFile(`${fdDir}/${fd}`); } catch { return null; }
      },
      DRM_ENGINE_PATTERN,
    );
    return sawDrmClient ? totalNs : null;
  }
  async sampleGpuEngineTimes(pids: readonly unknown[]): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    await Promise.allSettled((pids ?? []).map(async pid => {
      const safePid = Number(pid);
      if (!Number.isSafeInteger(safePid) || safePid <= 0) return;
      const totalNs = await this.sampleOneGpuEngine(safePid);
      if (totalNs != null) result[safePid] = totalNs;
    }));
    return result;
  }
}
