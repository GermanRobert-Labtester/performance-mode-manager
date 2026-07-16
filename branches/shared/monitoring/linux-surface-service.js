// Linux-wide subsystem orchestrator: security, virt, audio, storage, boot, services, hardware.
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFileAsync } from '../exec.js';
import { assertSafeSystemPath } from '../safe-path.js';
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
const FW_LEDGER_FILE = path.join(CONFIG_DIR, 'firmware-audit-ledger.json');

async function cmd(binary, args, timeout = 12_000) {
  try {
    const { stdout } = await execFileAsync(binary, args, { timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

async function readSys(filePath) {
  try {
    const safe = assertSafeSystemPath(filePath, { forWrite: false });
    return (await fs.readFile(safe, 'utf8')).trim();
  } catch {
    return null;
  }
}

async function listDir(dir) {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export class LinuxSurfaceService {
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
    let journalLines = [];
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
    const analyses = [];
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
    const devices = [];
    let riskAggregate = { score: 100, level: 'good', factors: [] };
    const blockDevs = (await listDir('/sys/block')).filter(d => !/^loop|^ram|^dm-/.test(d));
    for (const dev of blockDevs.slice(0, 4)) {
      const smart = await cmd('smartctl', ['-H', `/dev/${dev}`]);
      const smartParsed = smart ? parseSmartctlHealth(smart) : {};
      let nvme = {};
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

  async getUsbSnapshot() {
    const devices = [];
    const usbRoot = '/sys/bus/usb/devices';
    for (const entry of (await listDir(usbRoot)).filter(e => e.includes(':'))) {
      const base = path.join(usbRoot, entry);
      const product = await readSys(path.join(base, 'product'));
      const vendor = await readSys(path.join(base, 'idVendor'));
      const productId = await readSys(path.join(base, 'idProduct'));
      const control = await readSys(path.join(base, 'power/control'));
      const delay = await readSys(path.join(base, 'power/autosuspend_delay_ms'));
      if (!product && !vendor) continue;
      const dev = parseUsbDevicePower({
        name: product ?? entry,
        vendor,
        product: productId,
        control,
        autosuspendDelayMs: delay ? Number.parseInt(delay, 10) : null,
      });
      dev.recommended = recommendUsbPolicy(dev);
      dev.udevRule = buildUdevRule(dev, dev.recommended.profileId);
      devices.push(dev);
    }
    return { devices: devices.slice(0, 20), count: devices.length };
  }

  async getSystemdResilienceSnapshot() {
    const timerList = await cmd('systemctl', ['list-timers', '--all', '--no-pager']);
    const timers = parseSystemdTimerList(timerList ?? '');
    const missed = detectMissedTimerRuns(timers);
    const units = [];
    for (const svc of ['docker', 'bluetooth', 'NetworkManager', 'cups', 'fwupd']) {
      const show = await cmd('systemctl', ['show', `${svc}.service`, '--property=WatchdogUSec,RuntimeWatchdogUSec,Restart,RestartSec']);
      if (show) {
        const props = parseUnitWatchdogProps(show);
        units.push({ name: `${svc}.service`, ...props, longRunning: true });
      }
    }
    const watchdog = analyzeWatchdogCoverage(units);
    const template = suggestServiceResilience('example.service', 'daemon');
    return { timers: timers.slice(0, 15), missed, watchdog, resilienceTemplate: template };
  }

  async getFanThermalSnapshot() {
    const temp = Number.parseInt(await readSys('/sys/class/thermal/thermal_zone0/temp') ?? '0', 10) / 1000;
    let fanRpm = null;
    for (const entry of await listDir('/sys/class/hwmon')) {
      const base = path.join('/sys/class/hwmon', entry);
      const fan = await readSys(path.join(base, 'fan1_input'));
      if (fan) { fanRpm = Number.parseInt(fan, 10); break; }
    }
    const anomalies = detectThermalAnomaly({ tempC: temp, fanRpm });
    const preset = suggestFanPreset('balanced');
    return { tempC: temp || null, fanRpm, anomalies, preset };
  }

  async getSleepSnapshot() {
    const meminfo = await readSys('/proc/meminfo');
    const ramMb = Number.parseInt(/MemTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10) / 1024;
    const swapMb = Number.parseInt(/SwapTotal:\s+(\d+)/.exec(meminfo ?? '')?.[1] ?? '0', 10) / 1024;
    const cmdline = await readSys('/proc/cmdline');
    const resumeUuid = /resume=UUID=([^\s]+)/.exec(cmdline ?? '')?.[1] ?? null;
    const sleepConfText = await fs.readFile('/etc/systemd/sleep.conf', 'utf8').catch(() => '');
    const sleepConf = parseSleepConf(sleepConfText);
    const validation = validateSleepConfiguration({
      ramMb,
      swapMb,
      resumeUuid,
      swapHasResume: Boolean(resumeUuid),
      initramfsResume: /resume/i.test(await cmd('lsinitrd', ['-f', 'etc/cmdline.d']) ?? ''),
      sleepConf,
      hibernateMode: sleepConf.HibernateMode ?? 'suspend',
    });
    const journal = await cmd('journalctl', ['-b', '-1', '--no-pager', '-n', '80', '--output=cat', '-g', 'suspend|hibernate|PM:'], 12_000);
    const timeline = parseSleepJournalTimeline((journal ?? '').split('\n'));
    return { validation, sleepConf, timeline, ramMb, swapMb };
  }

  async getFirmwareReadinessSnapshot() {
    const efivarfs = await cmd('mount', ['-t', 'efivarfs']);
    const fwupd = await cmd('fwupdmgr', ['get-devices']);
    const mokutil = await cmd('mokutil', ['--sb-state']);
    const secureBoot = /enabled/i.test(mokutil ?? '') ? 'enabled' : /disabled/i.test(mokutil ?? '') ? 'disabled' : 'unknown';
    const readiness = assessFirmwareReadiness({
      uefiMode: Boolean(efivarfs),
      efivarfsMounted: Boolean(efivarfs),
      efivarfsRw: /rw,/.test(efivarfs ?? '') || !/ro,/.test(efivarfs ?? ''),
      fwupdDevicesOk: Boolean(fwupd && !/failed/i.test(fwupd)),
      secureBoot,
      pendingCapsules: (fwupd?.match(/pending/gi) ?? []).length,
    });
    let ledger = [];
    try {
      ledger = JSON.parse(await fs.readFile(FW_LEDGER_FILE, 'utf8'));
    } catch { /* empty */ }
    return { readiness, ledgerSummary: summarizeFirmwareLedger(ledger), ledgerEntries: ledger.slice(-5) };
  }

  async getBluetoothSnapshot() {
    const bt = await cmd('bluetoothctl', ['show']);
    const devices = await cmd('bluetoothctl', ['devices']);
    const deviceList = [];
    for (const line of (devices ?? '').split('\n').slice(0, 3)) {
      const mac = /Device\s+(\S+)/.exec(line)?.[1];
      if (!mac) continue;
      const info = await cmd('bluetoothctl', ['info', mac]);
      deviceList.push(parseBluetoothDeviceInfo(info ?? ''));
    }
    const codecHints = explainCodecFallback({ micActive: false });
    return { available: Boolean(bt), powered: /Powered:\s*yes/i.test(bt ?? ''), devices: deviceList, codecHints };
  }

  async getPrintingSnapshot() {
    const lpstat = await cmd('lpstat', ['-v']);
    const printers = parseLpstatPrinters(lpstat ?? '');
    const ippUsb = await cmd('systemctl', ['is-active', 'ipp-usb']);
    const conflicts = detectIppUsbConflict({ printers, ippUsbRunning: ippUsb?.trim() === 'active' });
    return {
      available: Boolean(lpstat),
      printers: printers.map(p => ({ ...p, backend: classifyPrinterBackend(p.uri) })),
      conflicts,
      cupsActive: (await cmd('systemctl', ['is-active', 'cups']))?.trim() === 'active',
    };
  }

  async getBatterySnapshot() {
    const ideapad = await readSys('/sys/class/power_supply/BAT0/charge_control_end_threshold');
    const status = await readSys('/sys/class/power_supply/ADP0/online') ?? await readSys('/sys/class/power_supply/AC/online');
    const onAc = status === '1';
    const surface = detectBatteryControlSurface({
      ideapad: ideapad != null,
      tlpActive: (await cmd('systemctl', ['is-active', 'tlp']))?.trim() === 'active',
    });
    const currentThreshold = ideapad ? Number.parseInt(ideapad, 10) : null;
    const recommended = recommendBatteryProfile({ onAc });
    return { surface, currentThreshold, onAc, recommended, profiles: BATTERY_PROFILES };
  }

  async getScheduledJobsSnapshot() {
    const cronUser = await cmd('crontab', ['-l']);
    const cron = parseCrontabEntries(cronUser ?? '', 'user');
    const timerList = await cmd('systemctl', ['list-timers', '--all', '--no-pager']);
    const timers = parseSystemdTimerList(timerList ?? '');
    const overlaps = detectJobOverlap({ cron, timers });
    const migrations = cron.slice(0, 3).map(suggestCronMigration);
    return { cron, timers: timers.slice(0, 10), overlaps, migrations };
  }

  async getMultipathSnapshot() {
    const ll = await cmd('multipath', ['-ll']);
    const maps = parseMultipathLl(ll ?? '');
    const redundancy = assessPathRedundancy(maps);
    const iscsi = await cmd('iscsiadm', ['-m', 'session']);
    return { available: Boolean(ll), maps, redundancy, iscsiSessions: (iscsi?.split('\n').filter(Boolean) ?? []).length };
  }

  async getHardwarePolicySnapshot() {
    const usbDevs = (await this.getUsbSnapshot()).devices;
    const events = usbDevs.flatMap(d => matchHardwareEvent(d.name));
    return { events, summary: summarizeHardwarePolicies(events) };
  }
}

export default new LinuxSurfaceService();