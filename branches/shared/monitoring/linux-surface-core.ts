// Linux-wide subsystem orchestrator: security, virt, audio, storage, boot, services, hardware.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFileAsync } from '../exec.js';
import { readSys } from '../sys-read.js';
import { parseSelinuxEnforce } from './security-performance-intelligence.js';
import {
  buildDenialTimeline, detectContextMismatches, rankSelinuxFixes, classifySelinuxHealth,
} from './selinux-repair-intelligence.js';
import {
  parseAaStatus, buildAppArmorDenialTimeline, rankAppArmorFixes,
} from './apparmor-intelligence.js';
import { detectMacFramework, buildUnifiedBlockedAppPanel } from './mac-framework-intelligence.js';
import {
  parseNftRulesetSummary, classifyFirewallPosture, suggestPacketTrace,
} from './nftables-intelligence.js';
import { parseWgShow, recommendWireGuardMtu, classifyWireGuardHealth } from './wireguard-intelligence.js';
import {
  parseVirshList, analyzeLibvirtXml, gradeVmProfile, buildGuestLatencyRisks, parseHugepageInfo,
} from './kvm-libvirt-intelligence.js';
import {
  parsePipewireConfig, countPipewireXruns, recommendPipewireLatencyProfile, buildRecordingSessionStack,
} from './pipewire-intelligence.js';
import {
  parseSmartctlHealth, parseNvmeSmartLog, parseBtrfsScrubStatus, parseMdadmDetail, computeFilesystemRiskScore,
} from './storage-health-intelligence.js';
import {
  parseEfiBootEntries, detectBootloader, assessSecureBoot, detectStaleBootEntries,
} from './boot-security-intelligence.js';
import {
  parseUsbDevicePower, recommendUsbPolicy, buildUdevRule,
} from './usb-autosuspend-intelligence.js';
import {
  parseSystemdTimerList, detectMissedTimerRuns, analyzeWatchdogCoverage, suggestServiceResilience,
  parseUnitWatchdogProps,
} from './systemd-resilience-intelligence.js';
import { detectThermalAnomaly, suggestFanPreset } from './fan-thermal-intelligence.js';
import {
  validateSleepConfiguration, parseSleepJournalTimeline, parseSleepConf,
} from './sleep-state-intelligence.js';
import { assessFirmwareReadiness, summarizeFirmwareLedger } from './firmware-readiness-intelligence.js';
import { parseBluetoothDeviceInfo, explainCodecFallback } from './bluetooth-audio-intelligence.js';
import {
  parseLpstatPrinters, detectIppUsbConflict, classifyPrinterBackend,
} from './printing-intelligence.js';
import {
  detectBatteryControlSurface, recommendBatteryProfile, BATTERY_PROFILES,
} from './battery-governance-intelligence.js';
import {
  parseCrontabEntries, detectJobOverlap, suggestCronMigration,
} from './scheduled-jobs-intelligence.js';
import { parseMultipathLl, assessPathRedundancy } from './multipath-intelligence.js';
import { matchHardwareEvent, summarizeHardwarePolicies } from './hardware-policy-intelligence.js';

const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
export const FW_LEDGER_FILE = path.join(CONFIG_DIR, 'firmware-audit-ledger.json');

export async function cmd(binary: string, args: string[], timeout: number = 12_000): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

export async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export class LinuxSurfaceCore {
  // Declared for subclass (LinuxSurfaceOps) implementations; stubs satisfy base typing.
  async getUsbSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getSystemdResilienceSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getFanThermalSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getSleepSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getFirmwareReadinessSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getBluetoothSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getPrintingSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getBatterySnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getScheduledJobsSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getMultipathSnapshot(): Promise<Record<string, unknown>> { return {}; }
  async getHardwarePolicySnapshot(): Promise<Record<string, unknown>> { return {}; }

  async getSnapshot() {
    const timestamp = Date.now();
    const [
      mac, selinux, apparmor, firewall, wireguard, virtualization, audio,
      storageHealth, bootSecurity, usb, systemdResilience, fanThermal,
      sleep, firmwareReadiness, bluetooth, printing, battery, scheduledJobs,
      multipath, hardwarePolicy,
    ] = await Promise.all([
      this.getMacSnapshot(),
      this.getSelinuxSnapshot(),
      this.getAppArmorSnapshot(),
      this.getFirewallSnapshot(),
      this.getWireguardSnapshot(),
      this.getVirtualizationSnapshot(),
      this.getAudioSnapshot(),
      this.getStorageHealthSnapshot(),
      this.getBootSecuritySnapshot(),
      this.getUsbSnapshot(),
      this.getSystemdResilienceSnapshot(),
      this.getFanThermalSnapshot(),
      this.getSleepSnapshot(),
      this.getFirmwareReadinessSnapshot(),
      this.getBluetoothSnapshot(),
      this.getPrintingSnapshot(),
      this.getBatterySnapshot(),
      this.getScheduledJobsSnapshot(),
      this.getMultipathSnapshot(),
      this.getHardwarePolicySnapshot(),
    ]);

    const blockedPanel = buildUnifiedBlockedAppPanel({ framework: mac.framework, selinux, apparmor });

    return {
      timestamp,
      mac: { ...mac, blockedPanel },
      selinux,
      apparmor,
      firewall,
      wireguard,
      virtualization,
      audio,
      storageHealth,
      bootSecurity,
      usb,
      systemdResilience,
      fanThermal,
      sleep,
      firmwareReadiness,
      bluetooth,
      printing,
      battery,
      scheduledJobs,
      multipath,
      hardwarePolicy,
    };
  }
  async getMacSnapshot() {
    const enforce = await readSys('/sys/fs/selinux/enforce');
    const selinuxEnforce = parseSelinuxEnforce(enforce);
    const aaStatus = await cmd('aa-status', ['--enabled']);
    const aaProfiles = aaStatus ? (parseAaStatus(aaStatus).total ?? 0) : 0;
    const securityfs = await readSys('/sys/kernel/security/lsm');
    const framework = detectMacFramework({
      selinuxEnforce,
      apparmorProfiles: aaProfiles,
      securityfs: securityfs?.includes('apparmor') ? 'apparmor' : null,
    });
    return { framework, selinuxEnforce, apparmorProfiles: aaProfiles };
  }
  async getSelinuxSnapshot() {
    const enforce = await readSys('/sys/fs/selinux/enforce');
    const selinuxEnforce = parseSelinuxEnforce(enforce);
    const available = selinuxEnforce !== 'unknown';
    let journalLines: string[] = [];
    if (available) {
      const out = await cmd('journalctl', ['-t', 'setroubleshoot', '-p', 'warning', '--no-pager', '-n', '100', '--output=cat'], 15_000)
        ?? await cmd('journalctl', ['--no-pager', '-n', '200', '--output=cat', '-g', 'avc: denied'], 15_000);
      journalLines = (out ?? '').split('\n');
    }
    const timeline = buildDenialTimeline(journalLines, 60);
    const mismatches = detectContextMismatches({ denials: timeline.recent });
    const fixes = rankSelinuxFixes({ denials: timeline.recent, mismatches });
    const health = classifySelinuxHealth({ enforcing: selinuxEnforce, timeline, mismatches });
    return { available, enforcing: selinuxEnforce, timeline, mismatches, fixes, health };
  }
  async getAppArmorSnapshot() {
    const statusText = await cmd('aa-status', []);
    const available = Boolean(statusText);
    const status = available ? parseAaStatus(statusText) : { profiles: [], total: 0 };
    const journal = await cmd('journalctl', ['--no-pager', '-n', '150', '--output=cat', '-g', 'apparmor'], 12_000);
    const timeline = buildAppArmorDenialTimeline((journal ?? '').split('\n'));
    const fixes = rankAppArmorFixes({ timeline, profiles: status.profiles });
    return { available, status, timeline, fixes };
  }
  async getFirewallSnapshot() {
    const nft = await cmd('nft', ['list', 'ruleset']);
    const summary = parseNftRulesetSummary(nft ?? '');
    const firewalld = await cmd('systemctl', ['is-active', 'firewalld']);
    const ufw = await cmd('ufw', ['status']);
    const posture = classifyFirewallPosture({
      tables: summary.tables,
      firewalldActive: firewalld?.trim() === 'active',
      ufwActive: /Status:\s*active/i.test(ufw ?? ''),
    });
    return { available: Boolean(nft), summary, posture, traceHints: suggestPacketTrace({}) };
  }
  async getWireguardSnapshot() {
    const wg = await cmd('wg', ['show', 'all', 'dump']);
    const show = await cmd('wg', ['show']);
    const interfaces = parseWgShow(show ?? '');
    const mtuHint = recommendWireGuardMtu({ pathMtu: 1500 });
    const health = classifyWireGuardHealth(interfaces);
    return { available: Boolean(wg ?? show), interfaces, mtuHint, health };
  }
  async getVirtualizationSnapshot() {
    const list = await cmd('virsh', ['list', '--all']);
    const available = Boolean(list);
    const vms = available ? parseVirshList(list) : [];
    const analyses: Array<{
      readonly name: string;
      readonly state: string;
      readonly analysis: ReturnType<typeof analyzeLibvirtXml>;
      readonly grades: {
        readonly workstation: ReturnType<typeof gradeVmProfile>;
        readonly gaming: ReturnType<typeof gradeVmProfile>;
        readonly server: ReturnType<typeof gradeVmProfile>;
      };
      readonly latencyRisks: ReturnType<typeof buildGuestLatencyRisks>;
    }> = [];
    for (const vm of vms.slice(0, 5)) {
      const xml = await cmd('virsh', ['dumpxml', vm.name]);
      if (!xml) continue;
      const analysis = analyzeLibvirtXml(xml);
      analyses.push({
        name: vm.name,
        state: vm.state,
        analysis,
        grades: {
          workstation: gradeVmProfile(analysis, 'workstation'),
          gaming: gradeVmProfile(analysis, 'gaming'),
          server: gradeVmProfile(analysis, 'server'),
        },
        latencyRisks: buildGuestLatencyRisks(analysis),
      });
    }
    const meminfo = await readSys('/proc/meminfo');
    const hugepages = parseHugepageInfo(meminfo);
    return { available, vms, analyses, hugepages };
  }
  async getAudioSnapshot() {
    const pwConf = await fs.readFile('/etc/pipewire/pipewire.conf', 'utf8').catch(() => '');
    const userPwConf = await fs.readFile(path.join(os.homedir(), '.config/pipewire/pipewire.conf'), 'utf8').catch(() => '');
    const config = parsePipewireConfig(pwConf + userPwConf);
    const journal = await cmd('journalctl', ['--no-pager', '-n', '100', '--output=cat', '-u', 'pipewire'], 10_000);
    const xruns = countPipewireXruns((journal ?? '').split('\n'));
    const governor = await readSys('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor');
    const profile = recommendPipewireLatencyProfile({ xruns: xruns.total, governor: governor ?? 'unknown' });
    const recordingStack = buildRecordingSessionStack();
    const pipewireActive = (await cmd('systemctl', ['--user', 'is-active', 'pipewire']))?.trim() === 'active';
    return { available: pipewireActive || Boolean(pwConf), config, xruns, profile, recordingStack, governor };
  }
  async getStorageHealthSnapshot() {
    const devices: Array<{
      readonly device: string;
      readonly smart: ReturnType<typeof parseSmartctlHealth> | Record<string, never>;
      readonly nvme: ReturnType<typeof parseNvmeSmartLog> | Record<string, never>;
      readonly risk: ReturnType<typeof computeFilesystemRiskScore>;
    }> = [];
    let riskAggregate: ReturnType<typeof computeFilesystemRiskScore> = { score: 100, level: 'good', factors: [] };
    const blockDevs = (await listDir('/sys/block')).filter(d => !/^loop|^ram|^dm-/.test(d));
    for (const dev of blockDevs.slice(0, 4)) {
      const smart = await cmd('smartctl', ['-H', `/dev/${dev}`]);
      const smartParsed = smart ? parseSmartctlHealth(smart) : {};
      let nvme: ReturnType<typeof parseNvmeSmartLog> | Record<string, never> = {};
      if (dev.startsWith('nvme')) {
        const nvmeLog = await cmd('nvme', ['smart-log', `/dev/${dev}`]);
        nvme = nvmeLog ? parseNvmeSmartLog(nvmeLog) : {};
      }
      const risk = computeFilesystemRiskScore({ smart: smartParsed, nvme });
      devices.push({ device: dev, smart: smartParsed, nvme, risk });
      if (risk.score < riskAggregate.score) riskAggregate = risk;
    }
    const btrfs = await cmd('btrfs', ['filesystem', 'show']);
    const btrfsScrub = parseBtrfsScrubStatus(btrfs ?? '');
    const mdstat = await readSys('/proc/mdstat');
    const mdadm = /active|degraded/i.test(mdstat ?? '') ? parseMdadmDetail(mdstat) : { degraded: false };
    return { devices, risk: riskAggregate, btrfs: btrfsScrub, mdadm, mdstat: mdstat?.slice(0, 500) ?? null };
  }
  async getBootSecuritySnapshot() {
    const efibootmgr = await cmd('efibootmgr', []);
    const mokutil = await cmd('mokutil', ['--sb-state']);
    const firmwareMode = await cmd('mokutil', ['--fb-mode']);
    const cmdline = await readSys('/proc/cmdline');
    const entries = parseEfiBootEntries(efibootmgr ?? '');
    const bootloader = detectBootloader({ cmdline, efiVars: Boolean(efibootmgr), bootEntries: entries });
    const secureBoot = assessSecureBoot({ mokutil, firmwareMode });
    const kernels = (await cmd('rpm', ['-q', 'kernel', '--qf', '%{VERSION}-%{RELEASE}.%{ARCH}\n']))?.split('\n').filter(Boolean) ?? [];
    const stale = detectStaleBootEntries(entries, kernels);
    return { bootloader, secureBoot, entries: entries.slice(0, 10), stale, available: Boolean(efibootmgr ?? mokutil) };
  }
}
