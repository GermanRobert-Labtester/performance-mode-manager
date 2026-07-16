// Laptop/tower platform reads: battery, PCIe topology, PSU estimate, fans, hybrid GPU.
import { execFileAsync } from '../exec.js';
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


async function readSysFile(filePath) {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export class PlatformService {
  constructor({ monitor = defaultMonitor } = {}) {
    this.monitor = monitor;
  }

  async readDmi() {
    const fields = ['sys_vendor', 'product_name', 'product_version', 'bios_version', 'bios_date'];
    const dmi = {};
    for (const field of fields) {
      try {
        dmi[field] = await readSysFile(`/sys/class/dmi/id/${field}`);
      } catch {
        dmi[field] = null;
      }
    }
    return dmi;
  }

  async getBatteryHealth() {
    const timestamp = Date.now();
    const supplies = [];
    try {
      const names = await fs.readdir('/sys/class/power_supply');
      for (const name of names) {
        if (!/^BAT/i.test(name)) continue;
        const base = `/sys/class/power_supply/${name}`;
        const read = async (f) => readSysFile(`${base}/${f}`).catch(() => null);
        const [status, capacity, cycles, chargeThreshold, conservation] = await Promise.all([
          read('status'),
          read('capacity'),
          read('cycle_count'),
          read('charge_control_end_threshold'),
          fs.readFile('/sys/devices/platform/VPC2004:00/conservation_mode', 'utf8').catch(() => null),
        ]);
        supplies.push({
          name,
          status,
          capacityPercent: capacity != null ? Number.parseInt(capacity, 10) : null,
          cycleCount: cycles != null ? Number.parseInt(cycles, 10) : null,
          chargeThresholdPercent: chargeThreshold != null ? Number.parseInt(chargeThreshold, 10) : null,
          conservationMode: conservation != null ? Number.parseInt(conservation.trim(), 10) === 1 : null,
          ideapadPath: conservation != null ? '/sys/devices/platform/VPC2004:00/conservation_mode' : null,
        });
      }
    } catch (error) {
      logWarn('battery read failed:', error?.message || error);
    }
    return { timestamp, supplies, ideapadSupported: supplies.some(s => s.ideapadPath) };
  }

  async setBatteryChargeThreshold(percent) {
    const parsed = typeof percent === 'number'
      ? percent
      : (typeof percent === 'string' && /^\d+(?:\.\d+)?$/.test(percent) ? Number(percent) : Number.NaN);
    if (!Number.isFinite(parsed) || parsed < 40 || parsed > 100) {
      return { success: false, error: 'Threshold must be 40–100' };
    }
    const value = Math.round(parsed);
    const battery = await this.getBatteryHealth();
    const bat = battery.supplies[0];
    if (!bat) return { success: false, error: 'No battery sysfs entry found' };
    const thresholdPath = `/sys/class/power_supply/${bat.name}/charge_control_end_threshold`;
    try {
      assertSafeSystemPath(thresholdPath, { forWrite: true });
      await fs.writeFile(thresholdPath, `${value}\n`, 'utf8');
      return { success: true, percent: value };
    } catch {
      if (bat.ideapadPath && value <= 80) {
        try {
          const mode = value <= 60 ? 1 : 0;
          assertSafeSystemPath(bat.ideapadPath, { forWrite: true });
          await fs.writeFile(bat.ideapadPath, `${mode}\n`, 'utf8');
          return { success: true, percent: value, via: 'ideapad_conservation_mode', mode };
        } catch (error) {
          return { success: false, error: error?.message || String(error) };
        }
      }
      return { success: false, error: 'Charge threshold not writable on this hardware' };
    }
  }

  async getAdaptivePerformance() {
    const timestamp = Date.now();
    const [cpuThermal, extended, amd] = await Promise.all([
      systemIntelligence.getCpuThermalIntelligence({ recordHistory: false }),
      this.monitor.getExtendedStats().catch(() => ({})),
      amdService.getRyzenAdjSnapshot().catch(() => null),
    ]);
    const headroom = buildThermalHeadroom(cpuThermal.zones?.[0], cpuThermal.throttle);
    const onBattery = extended?.battery?.status === 'Discharging';
    const actions = recommendAdaptiveThermal({
      headroomC: headroom?.headroomC,
      throttling: cpuThermal.throttle?.throttling,
      onBattery,
    });
    return {
      timestamp,
      tempC: cpuThermal.tempC,
      headroom,
      throttling: cpuThermal.throttle?.throttling,
      onBattery,
      ryzenadjAvailable: amd?.available && amd?.info?.rawAvailable,
      ryzenadjError: amd?.error ?? null,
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
          links.push({ slot: gpu.slot, ...gpu, ...parsePciLinkWidth(detail) });
        } catch {
          links.push(gpu);
        }
      }
      return { timestamp, gpus, links };
    } catch (error) {
      return { timestamp, gpus: [], links: [], error: error?.message || String(error) };
    }
  }

  async getPsuEstimate(psuRatingW = 65) {
    const timestamp = Date.now();
    const [stats, amdGpu, processPower] = await Promise.all([
      this.monitor.getSystemStats(),
      amdService.getAmdgpuTelemetry(),
      this.monitor.getProcessPower().catch(() => []),
    ]);
    const gpuW = amdGpu.devices?.[0]?.powerW ?? stats.power ?? 0;
    const cpuW = processPower.reduce((sum, p) => sum + (p.estCpuPowerW ?? 0), 0) || (stats.power ?? 0) * 0.6;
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
    const fans = [];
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
            rpm: Number.parseInt(input, 10),
            pwm: pwm != null ? Number.parseInt(pwm, 10) : null,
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
    const cards = await amdService.listAmdGpuCards();
    const drmCards = cards.map(c => ({ card: c.card, vendor: 'amd' }));
    let nvidiaPresent = false;
    let nvidiaQuery = null;
    let primeOffload = process.env.__NV_PRIME_RENDER_OFFLOAD ?? null;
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

export default new PlatformService();
