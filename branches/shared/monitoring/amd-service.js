// Live AMD CPU/APU/GPU reads — RyzenAdj, amdgpu telemetry, ROCm, AGESA.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import defaultMonitor from './monitor-service.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { warn as logWarn } from '../log.js';
import {
  AMD_APU_PROFILES,
  AMD_PSTATE_MODES,
  AMD_KERNEL_PARAMS,
  classifyAmdCpuFamily,
  parseRyzenAdjInfo,
  detectApuScenario,
  parseAmdPstateStatus,
  parseAmdPstateFromCmdline,
  parseAmdgpuDmesgFirmware,
  compareFirmwareOnDisk,
  parseRocmSmiSections,
  lookupAgesaIssues,
  parseAgesaFromText,
  parseAmdctlList,
  summarizeInfinityFabric,
} from './amd-intelligence.js';
import { readCurrentCmdline } from '../tuning/kernel-cmdline-service.js';

const execFileAsync = promisify(execFile);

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

async function commandOutput(binary, args, timeout = 20_000) {
  const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

async function readHwmonMetric(base, names) {
  for (const name of names) {
    try {
      const value = await readSysFile(`${base}/${name}`);
      const n = Number.parseFloat(value);
      if (Number.isFinite(n)) return n;
    } catch {
      // optional metric
    }
  }
  return null;
}

export class AmdService {
  constructor({ monitor = defaultMonitor } = {}) {
    this.monitor = monitor;
  }

  async getHardwareContext() {
    const extended = await this.monitor.getExtendedStats().catch(() => ({}));
    const modelName = extended?.cpuDetails?.modelName ?? '';
    const onBattery = extended?.battery?.status === 'Discharging';
    const classification = classifyAmdCpuFamily(modelName);
    return { modelName, onBattery, ...classification };
  }

  async getRyzenAdjSnapshot() {
    const timestamp = Date.now();
    const available = await commandAvailable('ryzenadj');
    let info = null;
    let error = null;
    if (available) {
      try {
        const stdout = await commandOutput('ryzenadj', ['--info'], 12_000);
        info = parseRyzenAdjInfo(stdout);
      } catch (err) {
        const stderr = err?.stderr ?? '';
        const stdout = err?.stdout ?? '';
        if (/secure boot|not writeable|Unable to init ryzenadj/i.test(`${stderr}\n${stdout}`)) {
          error = 'RyzenAdj cannot access SMU (Secure Boot on or PCI bus not writable). Disable Secure Boot or add iomem=relaxed.';
        } else {
          error = err?.message || String(err);
        }
        logWarn('ryzenadj --info failed:', error);
      }
    }
    return {
      timestamp,
      available,
      info,
      error,
      profiles: AMD_APU_PROFILES,
    };
  }

  async getAmdPstateSnapshot() {
    const timestamp = Date.now();
    let status = 'unknown';
    try {
      status = parseAmdPstateStatus(await readSysFile('/sys/devices/system/cpu/amd_pstate/status'));
    } catch {
      // driver absent
    }
    const cmdline = await readCurrentCmdline();
    const bootParam = parseAmdPstateFromCmdline(cmdline.booted);
    const pendingParam = parseAmdPstateFromCmdline(cmdline.pending);
    return {
      timestamp,
      status,
      bootParam,
      pendingParam,
      modes: AMD_PSTATE_MODES,
      driverPresent: status !== 'unknown',
    };
  }

  async listAmdGpuCards() {
    const cards = [];
    try {
      const entries = (await fs.readdir('/sys/class/drm')).filter(c => /^card\d+$/.test(c));
      for (const card of entries) {
        const base = `/sys/class/drm/${card}/device`;
        try {
          await fs.access(`${base}/vendor`);
          const vendor = await readSysFile(`${base}/vendor`);
          if (vendor !== '0x1002') continue;
          cards.push({ card, base });
        } catch {
          // not an AMD device node
        }
      }
    } catch (error) {
      logWarn('drm card enumeration failed:', error?.message || error);
    }
    return cards;
  }

  async readCardTelemetry(card) {
    const { card: cardId, base } = card;
    const hwmonBase = `${base}/hwmon`;
    let hwmonDir = null;
    try {
      const hwmons = await fs.readdir(hwmonBase);
      hwmonDir = hwmons[0] ? `${hwmonBase}/${hwmons[0]}` : null;
    } catch {
      hwmonDir = null;
    }
    const read = async (rel) => {
      try {
        return await readSysFile(`${base}/${rel}`);
      } catch {
        return null;
      }
    };
    const hwmon = async (names) => (hwmonDir ? readHwmonMetric(hwmonDir, names) : null);

    const [vbios, dpmLevel, busyPct, memUsed, memTotal] = await Promise.all([
      read('vbios_version'),
      read('power_dpm_force_performance_level'),
      read('gpu_busy_percent'),
      read('mem_info_vram_used'),
      read('mem_info_vram_total'),
    ]);

    const edgeTemp = await hwmon(['temp1_input', 'temp2_input']);
    const junctionTemp = await hwmon(['temp2_input', 'temp3_input']);
    const hotspotTemp = await hwmon(['temp3_input']);
    const fanRpm = await hwmon(['fan1_input']);
    const powerUw = await hwmon(['power1_average', 'power1_input']);
    const gpuClock = await hwmon(['freq1_input']);
    const memClock = await hwmon(['freq2_input']);

    let odClk = null;
    try {
      odClk = await readSysFile(`${base}/pp_od_clk_voltage`);
    } catch {
      odClk = null;
    }

    return {
      card: cardId,
      vbios,
      dpmLevel,
      busyPercent: busyPct != null ? Number.parseFloat(busyPct) : null,
      vramUsedBytes: memUsed != null ? Number.parseInt(memUsed, 10) : null,
      vramTotalBytes: memTotal != null ? Number.parseInt(memTotal, 10) : null,
      edgeTempC: edgeTemp != null ? edgeTemp / 1000 : null,
      junctionTempC: junctionTemp != null ? junctionTemp / 1000 : null,
      hotspotTempC: hotspotTemp != null ? hotspotTemp / 1000 : null,
      fanRpm,
      powerW: powerUw != null ? powerUw / 1e6 : null,
      gpuClockMhz: gpuClock != null ? gpuClock / 1_000_000 : null,
      memClockMhz: memClock != null ? memClock / 1_000_000 : null,
      overdriveAvailable: !!odClk,
      odClkVoltage: odClk,
    };
  }

  async getAmdgpuTelemetry() {
    const timestamp = Date.now();
    const cards = await this.listAmdGpuCards();
    const devices = await Promise.all(cards.map(card => this.readCardTelemetry(card)));
    const tools = {
      radeontop: await commandAvailable('radeontop'),
      amdgpuTop: await commandAvailable('amdgpu_top'),
      rocmSmi: await commandAvailable('rocm-smi'),
      amdSmi: await commandAvailable('amd-smi'),
    };
    return { timestamp, devices, tools };
  }

  async getFirmwareTracker() {
    const timestamp = Date.now();
    let dmesgLines = [];
    try {
      if (await commandAvailable('journalctl')) {
        const out = await commandOutput('journalctl', ['-k', '-g', 'amdgpu', '--no-pager', '-q'], 15_000);
        dmesgLines = out.split('\n').slice(-200);
      }
    } catch {
      try {
        const out = await commandOutput('dmesg', ['--color=never'], 8000);
        dmesgLines = out.split('\n').filter(l => /amdgpu/i.test(l)).slice(-200);
      } catch {
        // restricted
      }
    }
    const loaded = parseAmdgpuDmesgFirmware(dmesgLines);
    let diskFiles = [];
    try {
      const dir = '/lib/firmware/amdgpu';
      assertSafeSystemPath(dir, { forWrite: false });
      diskFiles = (await fs.readdir(dir)).filter(f => f.endsWith('.bin')).map(f => `amdgpu/${f}`);
    } catch {
      // firmware tree unreadable
    }
    const compare = compareFirmwareOnDisk(loaded, diskFiles);
    return { timestamp, ...compare, dmesgSample: dmesgLines.slice(-5) };
  }

  async getRocmHealth() {
    const timestamp = Date.now();
    const available = await commandAvailable('rocm-smi');
    if (!available) {
      return {
        timestamp,
        available: false,
        note: 'rocm-smi not installed — ROCm compute health unavailable.',
      };
    }
    try {
      const stdout = await commandOutput('rocm-smi', [
        '--showtemp', '--showpower', '--showuse', '--showmemuse', '--showproductname',
      ], 20_000);
      const parsed = parseRocmSmiSections(stdout);
      return {
        timestamp,
        available: true,
        parsed,
        computeReady: Number.isFinite(parsed.gpuUsePct) || Number.isFinite(parsed.edgeTempC),
        eccNote: 'ECC page retirement requires multi-GPU/instinct hardware — not exposed on this APU.',
        raw: stdout.length > 4000 ? `${stdout.slice(0, 4000)}…` : stdout,
      };
    } catch (error) {
      return {
        timestamp,
        available: true,
        error: error?.message || String(error),
        note: 'rocm-smi present but query failed — check ROCm driver/group membership.',
      };
    }
  }

  async getAgesaSnapshot() {
    const timestamp = Date.now();
    let version = null;
    let source = null;
    if (await commandAvailable('fwupdmgr')) {
      try {
        const out = await commandOutput('fwupdmgr', ['get-devices', '--show-all-devices'], 25_000);
        version = parseAgesaFromText(out);
        if (version) source = 'fwupdmgr';
      } catch {
        // fwupd may need polkit
      }
    }
    if (!version && await commandAvailable('agesafetch')) {
      try {
        const out = await commandOutput('agesafetch', [], 30_000);
        version = parseAgesaFromText(out) ?? out.trim().split('\n')[0];
        if (version) source = 'agesafetch';
      } catch {
        // needs root
      }
    }
    if (!version) {
      try {
        const bios = await readSysFile('/sys/class/dmi/id/bios_version');
        version = bios;
        source = 'dmi-bios-version';
      } catch {
        // no DMI
      }
    }
    const issues = lookupAgesaIssues(version ?? '');
    return { timestamp, version, source, issues };
  }

  async getToolAvailability() {
    return {
      ryzenadj: await commandAvailable('ryzenadj'),
      amdctl: await commandAvailable('amdctl'),
      agesafetch: await commandAvailable('agesafetch'),
      ryzenSmu: await this.isRyzenSmuLoaded(),
    };
  }

  async isRyzenSmuLoaded() {
    try {
      const mods = await readSysFile('/proc/modules');
      return /\bryzen_smu\b/.test(mods);
    } catch {
      return false;
    }
  }

  async getAmdctlSnapshot() {
    const timestamp = Date.now();
    const available = await commandAvailable('amdctl');
    if (!available) {
      return {
        timestamp,
        available: false,
        note: 'amdctl not installed — P-state voltage editing unavailable.',
      };
    }
    try {
      const stdout = await commandOutput('amdctl', ['list'], 10_000);
      return { timestamp, available: true, states: parseAmdctlList(stdout), dryRunFlag: '-t' };
    } catch (error) {
      return { timestamp, available: true, error: error?.message || String(error) };
    }
  }

  async getCurveOptimizerSnapshot() {
    const ryzenSmu = await this.isRyzenSmuLoaded();
    return {
      timestamp: Date.now(),
      available: ryzenSmu,
      note: ryzenSmu
        ? 'ryzen_smu is loaded — Curve Optimizer/PBO2 sysfs hooks are hardware/BIOS dependent; use BIOS for production tuning.'
        : 'Curve Optimizer requires ryzen_smu and supported desktop Zen 3+ — not exposed on most laptop APUs.',
      stabilityWorkflow: 'After any offset change, run stress-ng and revert on crash/hang.',
    };
  }

  async getScenarioRecommendation() {
    const hardware = await this.getHardwareContext();
    const processes = await this.monitor.sampleProcesses().catch(() => []);
    const recommendation = detectApuScenario(processes, { onBattery: hardware.onBattery });
    const profile = AMD_APU_PROFILES[recommendation.profileId] ?? null;
    return { timestamp: Date.now(), ...recommendation, profile, hardware };
  }

  async getAmdSnapshot() {
    const hardware = await this.getHardwareContext();
    const [
      ryzenadj,
      pstate,
      gpu,
      firmware,
      rocm,
      agesa,
      tools,
      amdctl,
      curveOptimizer,
      scenario,
    ] = await Promise.all([
      this.getRyzenAdjSnapshot(),
      this.getAmdPstateSnapshot(),
      this.getAmdgpuTelemetry(),
      this.getFirmwareTracker(),
      this.getRocmHealth(),
      this.getAgesaSnapshot(),
      this.getToolAvailability(),
      this.getAmdctlSnapshot(),
      this.getCurveOptimizerSnapshot(),
      this.getScenarioRecommendation(),
    ]);
    const infinityFabric = summarizeInfinityFabric(ryzenadj.info, hardware);
    return {
      timestamp: Date.now(),
      hardware,
      ryzenadj,
      pstate,
      gpu,
      firmware,
      rocm,
      agesa,
      tools,
      amdctl,
      curveOptimizer,
      scenario,
      infinityFabric,
      kernelParams: AMD_KERNEL_PARAMS,
    };
  }
}

export default new AmdService();