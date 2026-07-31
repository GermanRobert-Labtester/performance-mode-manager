// Split ops continuation.
import { AmdOpsCore, readSysFile, commandOutput } from './amd-ops-core.js';
import { commandAvailable, execFileAsync } from '../exec.js';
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
import { sanitizeErrorMessage } from '../safe-error.js';

export class AmdOps extends AmdOpsCore {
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
        error: sanitizeErrorMessage(error),
        note: 'rocm-smi present but query failed — check ROCm driver/group membership.',
      };
    }
  }
  async getAgesaSnapshot() {
    const timestamp = Date.now();
    let version: string | null = null;
    let source: string | null = null;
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
        version = parseAgesaFromText(out) ?? out.trim().split('\n')[0] ?? null;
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
      return { timestamp, available: true, error: sanitizeErrorMessage(error) };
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
    const processesValue: unknown = await this.monitor.sampleProcesses().catch(() => []);
    const processes = Array.isArray(processesValue) ? processesValue : [];
    const recommendation = detectApuScenario(processes, { onBattery: hardware.onBattery });
    const profile = AMD_APU_PROFILES[recommendation.profileId];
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
