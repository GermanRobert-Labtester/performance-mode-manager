// Split ops continuation.
import { PlatformOpsCore, isRecord, finiteNumber, readSysFile } from './platform-ops-core.js';
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import defaultMonitor from './monitor-service.js';
import systemIntelligence from './system-intelligence-service.js';
import amdService from './amd-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  parsePciGpuTopology,
  parsePciLinkWidth,
  parseHybridGpuState,
  estimatePsuLoad,
  recommendAdaptiveThermal,
} from './firmware-intelligence.js';
import { buildThermalHeadroom } from './cpu-thermal-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

export class PlatformOps extends PlatformOpsCore {
  async getAdaptivePerformance() {
    const timestamp = Date.now();
    const [cpuThermal, extended, amd] = await Promise.all([
      this.systemIntelligence.getCpuThermalIntelligence({ recordHistory: false }),
      this.monitor.getExtendedStats().catch(() => ({})),
      this.amd.getRyzenAdjSnapshot().catch(() => null),
    ]);
    const thermalRecord = isRecord(cpuThermal) ? cpuThermal : {};
    const zones = Array.isArray(thermalRecord.zones) ? thermalRecord.zones : [];
    const zone = isRecord(zones[0]) ? zones[0] : {};
    const throttle = isRecord(thermalRecord.throttle) ? thermalRecord.throttle : {};
    const tempC = finiteNumber(zone.tempC);
    const tripC = finiteNumber(zone.tripC);
    const headroom = buildThermalHeadroom({ tempC, tripC });
    const extendedRecord = isRecord(extended) ? extended : {};
    const battery = isRecord(extendedRecord.battery) ? extendedRecord.battery : {};
    const onBattery = battery.status === 'Discharging';
    const actions = recommendAdaptiveThermal({
      headroomC: headroom?.headroomC,
      throttling: throttle.throttling === true,
      onBattery,
    });
    return {
      timestamp,
      tempC: finiteNumber(thermalRecord.tempC),
      headroom,
      throttling: throttle.throttling === true,
      onBattery,
      ryzenadjAvailable: isRecord(amd) && amd.available === true && isRecord(amd.info) && amd.info.rawAvailable === true,
      ryzenadjError: isRecord(amd) && typeof amd.error === 'string' ? amd.error : null,
      recommendedActions: actions,
    };
  }
  async getPciTopology() {
    const timestamp = Date.now();
    if (!await commandAvailable('lspci')) return { timestamp, gpus: [], links: [] };
    try {
      const { stdout: list } = await execFileAsync('lspci', ['-nn'], { timeout: 8000 });
      const gpus = parsePciGpuTopology(list.split('\n'));
      const links = [];
      for (const gpu of gpus.slice(0, 4)) {
        try {
          const { stdout: detail } = await execFileAsync('lspci', ['-vvv', '-s', gpu.slot], { timeout: 8000 });
          links.push({ ...gpu, ...parsePciLinkWidth(detail) });
        } catch {
          links.push(gpu);
        }
      }
      return { timestamp, gpus, links };
    } catch (error) {
      return { timestamp, gpus: [], links: [], error: sanitizeErrorMessage(error) };
    }
  }
  async getPsuEstimate(psuRatingW = 65) {
    const timestamp = Date.now();
    const [stats, amdGpu, processPower] = await Promise.all([
      this.monitor.getSystemStats(),
      this.amd.getAmdgpuTelemetry(),
      this.monitor.getProcessPower().catch(() => []),
    ]);
    const statsRecord = isRecord(stats) ? stats : {};
    const amdGpuRecord = isRecord(amdGpu) ? amdGpu : {};
    const devices = Array.isArray(amdGpuRecord.devices) ? amdGpuRecord.devices : [];
    const firstDevice = isRecord(devices[0]) ? devices[0] : {};
    const systemPower = finiteNumber(statsRecord.power) ?? 0;
    const gpuW = finiteNumber(firstDevice.powerW) ?? systemPower;
    const processRows = Array.isArray(processPower) ? processPower.filter(isRecord) : [];
    const cpuW = processRows.reduce((sum, process) => sum + (finiteNumber(process.estCpuPowerW) ?? 0), 0)
      || systemPower * 0.6;
    const estimate = estimatePsuLoad({
      cpuW,
      gpuW,
      storageW: 8,
      fansW: 5,
      miscW: 12,
    }, psuRatingW);
    return { timestamp, ...estimate, note: 'Laptop PSU rating assumed 65 W unless configured.' };
  }
  async getFanSensors() {
    const timestamp = Date.now();
    const fans: Array<{
      hwmon: string;
      name: string;
      fan: number;
      rpm: number | null;
      pwm: number | null;
    }> = [];
    try {
      const hwmons = await fs.readdir('/sys/class/hwmon');
      for (const hwmon of hwmons) {
        const base = `/sys/class/hwmon/${hwmon}`;
        const name = await readSysFile(`${base}/name`).catch(() => hwmon);
        for (let i = 1; i <= 6; i += 1) {
          const input = await readSysFile(`${base}/fan${i}_input`).catch(() => null);
          if (input == null) continue;
          const pwm = await readSysFile(`${base}/pwm${i}`).catch(() => null);
          fans.push({
            hwmon,
            name,
            fan: i,
            rpm: finiteNumber(input),
            pwm: finiteNumber(pwm),
          });
        }
      }
    } catch {
      // no hwmon
    }
    return { timestamp, fans, designerNote: 'Fan curve designer is read-only until PWM write policies are defined.' };
  }
  async getHybridGpuStatus() {
    const timestamp = Date.now();
    const cardsValue: unknown = await this.amd.listAmdGpuCards();
    const cards = Array.isArray(cardsValue) ? cardsValue.filter(isRecord) : [];
    const drmCards = cards
      .filter(card => typeof card.card === 'string')
      .map(card => ({ card: String(card.card), vendor: 'amd' }));
    let nvidiaPresent = false;
    let nvidiaQuery = null;
    const primeOffload = process.env.__NV_PRIME_RENDER_OFFLOAD ?? null;
    if (await commandAvailable('nvidia-smi')) {
      try {
        await execFileAsync('nvidia-smi', ['-L'], { timeout: 3000 });
        nvidiaPresent = true;
        const { stdout } = await execFileAsync('nvidia-smi', ['-q'], { timeout: 8000, maxBuffer: 2 * 1024 * 1024 });
        nvidiaQuery = stdout;
        drmCards.push({ card: 'nvidia0', vendor: 'nvidia' });
      } catch {
        nvidiaPresent = false;
      }
    }
    return {
      timestamp,
      ...parseHybridGpuState({ drmCards, nvidiaPresent, primeOffload }),
      nvidiaQueryAvailable: !!nvidiaQuery,
    };
  }
  async getPlatformSnapshot() {
    const [dmi, battery, adaptive, pci, psu, fans, hybrid] = await Promise.all([
      this.readDmi(),
      this.getBatteryHealth(),
      this.getAdaptivePerformance(),
      this.getPciTopology(),
      this.getPsuEstimate(),
      this.getFanSensors(),
      this.getHybridGpuStatus(),
    ]);
    return { timestamp: Date.now(), dmi, battery, adaptive, pci, psu, fans, hybrid };
  }
}
