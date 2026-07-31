// Continuation of metric readers (MonitorMetricsPower).
import { MonitorMetricsDiskNet } from './monitor-metrics-disk-net.js';
import {
  DRM_ENGINE_PATTERN,
  emptyCpuDetails,
  readSysFile,
  settleReader,
  type GpuSource,
  type SysInfo,
} from './monitor-metrics-shared.js';
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import { assertSafeSystemPath, sanitizeProcessCommand } from '../safe-path.js';
import { atIndex } from '../safe-iter.js';
import { internString, topK, uniqueBy } from '../perf/index.js';
import { computeGpuBusyPercents, estimateProcessPower, type EngineTimeMap } from './process-power-estimate.js';
import { warn as logWarn } from '../log.js';
import {
  firstSamplePowerWatts,
  maxPowerUwFromHwmon,
  powerWattsFromDelta,
  sumDrmEngineNs,
} from './monitor-power-helpers.js';
import {
  defaultRouteIface,
  isPseudoFilesystem,
  parseNetDevLine,
  throughputFromSamples,
} from './monitor-network-helpers.js';
import { aggregateBatteryDevices, batteryCapacityFromFields } from './monitor-battery-helpers.js';
import type {
  BatteryDevice,
  BatterySnapshot,
  CpuDetails,
  CpuSample,
  MonitorDisk,
  MonitorProcess,
  NetworkSample,
  NetworkThroughput,
  RaplSample,
} from './monitor-service-types.js';

export class MonitorMetricsPower extends MonitorMetricsDiskNet {
  override async readSupplyPowerMicrowatts(basePath: string): Promise<number> {
    let uw = 0;
    try {
      uw = parseInt(await readSysFile(`${basePath}/power_now`), 10) || 0;
    } catch (e) { /* no power_now */ }
    if (uw > 0) return uw;

    try {
      const currentUa = parseInt(await readSysFile(`${basePath}/current_now`), 10) || 0;
      const voltageUv = parseInt(await readSysFile(`${basePath}/voltage_now`), 10) || 0;
      if (currentUa > 0 && voltageUv > 0) {
        uw = Math.round((currentUa * voltageUv) / 1e6);
      }
    } catch (e) { /* no current/voltage */ }
    return uw;
  }
  async readPowerFromSupplies() {
    try {
      const supplies = await fs.readdir('/sys/class/power_supply');
      let totalUw = 0;
      for (const supply of supplies) {
        const base = `/sys/class/power_supply/${supply}`;
        const type = await readSysFile(`${base}/type`).catch(() => '');
        const status = await readSysFile(`${base}/status`).catch(() => '');
        // Battery discharge rate approximates whole-system draw. Adapter and
        // charging-battery values overlap and must not be summed together.
        if (type !== 'Battery' || status !== 'Discharging') continue;
        totalUw += await this.readSupplyPowerMicrowatts(base);
      }
      return totalUw / 1e6;
    } catch (e) {
      return 0;
    }
  }
  async findRaplEnergyPath() {
    const preferred = [
      '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/intel-rapl:0:0/energy_uj',
      '/sys/devices/virtual/powercap/intel-rapl/intel-rapl:0/energy_uj',
    ];
    for (const path of preferred) {
      try {
        await fs.access(path);
        return path;
      } catch (e) { /* try next */ }
    }
    try {
      const caps = await fs.readdir('/sys/devices/virtual/powercap');
      for (const cap of caps) {
        const path = `/sys/devices/virtual/powercap/${cap}/energy_uj`;
        try {
          await fs.access(path);
          return path;
        } catch (e) { /* not at this level */ }
      }
    } catch (e) { /* no powercap */ }
    return null;
  }
  async sampleFirstRaplWindow(path: string, firstUj: number, firstTime: number): Promise<number> {
    await new Promise(r => setTimeout(r, 150));
    try {
      const secondUj = parseInt(await readSysFile(path), 10);
      const secondTime = Date.now();
      this.lastRaplSample = { energyUj: secondUj, timestamp: secondTime };
      this.lastRaplPower = firstSamplePowerWatts(firstUj, firstTime, secondUj, secondTime);
      return this.lastRaplPower;
    } catch {
      return 0;
    }
  }
  async sampleRaplPowerWatts() {
    if (this.raplPath === undefined) {
      this.raplPath = await this.findRaplEnergyPath();
    }
    if (!this.raplPath) return 0;

    let energyUj: number;
    try {
      energyUj = parseInt(await readSysFile(this.raplPath), 10);
      if (!Number.isFinite(energyUj)) return this.lastRaplPower;
    } catch {
      return this.lastRaplPower;
    }

    const now = Date.now();
    const previous = this.lastRaplSample;
    if (!previous) {
      this.lastRaplSample = { energyUj, timestamp: now };
      return this.sampleFirstRaplWindow(this.raplPath, energyUj, now);
    }

    const result = powerWattsFromDelta(previous, energyUj, now, this.lastRaplPower);
    this.lastRaplSample = result.sample;
    this.lastRaplPower = result.power;
    return this.lastRaplPower;
  }
  async listHwmonEntries(hwmon: string): Promise<string[] | null> {
    try { return await fs.readdir(`/sys/class/hwmon/${hwmon}`); } catch { return null; }
  }
  async readHwmonPowerInput(hwmon: string, entry: string): Promise<number | null> {
    try {
      return parseInt(await readSysFile(`/sys/class/hwmon/${hwmon}/${entry}`), 10) || 0;
    } catch {
      return null;
    }
  }
  async readPowerFromHwmon() {
    try {
      const hwmons = (await fs.readdir('/sys/class/hwmon')).filter(name => name.startsWith('hwmon'));
      const maxUw = await maxPowerUwFromHwmon(
        hwmons,
        (hwmon) => this.listHwmonEntries(hwmon),
        (hwmon, entry) => this.readHwmonPowerInput(hwmon, entry),
      );
      return maxUw / 1e6;
    } catch {
      return 0;
    }
  }
  async readPowerDraw() {
    const supplyW = await this.readPowerFromSupplies();
    if (supplyW > 0) return supplyW;

    const raplW = await this.sampleRaplPowerWatts();
    if (raplW > 0) return raplW;

    return await this.readPowerFromHwmon();
  }

}
