// Split ops continuation.
import { LinuxSurfaceCore, cmd, listDir, FW_LEDGER_FILE } from './linux-surface-core.js';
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

export class LinuxSurfaceOps extends LinuxSurfaceCore {
  override async getUsbSnapshot() {
    const devices: Array<ReturnType<typeof parseUsbDevicePower> & {
      readonly recommended: ReturnType<typeof recommendUsbPolicy>;
      readonly udevRule: ReturnType<typeof buildUdevRule>;
    }> = [];
    const usbRoot = '/sys/bus/usb/devices';
    for (const entry of (await listDir(usbRoot)).filter(e => e.includes(':'))) {
      const base = path.join(usbRoot, entry);
      const product = await readSys(path.join(base, 'product'));
      const vendor = await readSys(path.join(base, 'idVendor'));
      const productId = await readSys(path.join(base, 'idProduct'));
      const control = await readSys(path.join(base, 'power/control'));
      const delay = await readSys(path.join(base, 'power/autosuspend_delay_ms'));
      if (!product && !vendor) continue;
      const parsed = parseUsbDevicePower({
        name: product ?? entry,
        vendor,
        product: productId,
        control,
        autosuspendDelayMs: delay ? Number.parseInt(delay, 10) : null,
      });
      const recommended = recommendUsbPolicy(parsed);
      devices.push({
        ...parsed,
        recommended,
        udevRule: buildUdevRule(parsed, recommended.profileId),
      });
    }
    return { devices: devices.slice(0, 20), count: devices.length };
  }
  override async getSystemdResilienceSnapshot() {
    const timerList = await cmd('systemctl', ['list-timers', '--all', '--no-pager']);
    const timers = parseSystemdTimerList(timerList ?? '');
    const missed = detectMissedTimerRuns(timers);
    const units: Array<ReturnType<typeof parseUnitWatchdogProps> & { readonly name: string; readonly longRunning: true }> = [];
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
  override async getFanThermalSnapshot() {
    const temp = Number.parseInt(await readSys('/sys/class/thermal/thermal_zone0/temp') ?? '0', 10) / 1000;
    let fanRpm: number | null = null;
    for (const entry of await listDir('/sys/class/hwmon')) {
      const base = path.join('/sys/class/hwmon', entry);
      const fan = await readSys(path.join(base, 'fan1_input'));
      if (fan) {
        const parsed = Number.parseInt(fan, 10);
        fanRpm = Number.isFinite(parsed) ? parsed : null;
        break;
      }
    }
    const anomalies = detectThermalAnomaly({ tempC: temp, fanRpm });
    const preset = suggestFanPreset('balanced');
    return { tempC: temp || null, fanRpm, anomalies, preset };
  }
  override async getSleepSnapshot() {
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
  override async getFirmwareReadinessSnapshot() {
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
    let ledger: unknown[] = [];
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(FW_LEDGER_FILE, 'utf8'));
      ledger = Array.isArray(parsed) ? parsed.slice(-100) : [];
    } catch { /* empty */ }
    return { readiness, ledgerSummary: summarizeFirmwareLedger(ledger), ledgerEntries: ledger.slice(-5) };
  }
  override async getBluetoothSnapshot() {
    const bt = await cmd('bluetoothctl', ['show']);
    const devices = await cmd('bluetoothctl', ['devices']);
    const deviceList: Array<ReturnType<typeof parseBluetoothDeviceInfo>> = [];
    for (const line of (devices ?? '').split('\n').slice(0, 3)) {
      const mac = /Device\s+(\S+)/.exec(line)?.[1];
      if (!mac) continue;
      const info = await cmd('bluetoothctl', ['info', mac]);
      deviceList.push(parseBluetoothDeviceInfo(info ?? ''));
    }
    const codecHints = explainCodecFallback({ micActive: false });
    return { available: Boolean(bt), powered: /Powered:\s*yes/i.test(bt ?? ''), devices: deviceList, codecHints };
  }
  override async getPrintingSnapshot() {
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
  override async getBatterySnapshot() {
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
  override async getScheduledJobsSnapshot() {
    const cronUser = await cmd('crontab', ['-l']);
    const cron = parseCrontabEntries(cronUser ?? '', 'user');
    const timerList = await cmd('systemctl', ['list-timers', '--all', '--no-pager']);
    const timers = parseSystemdTimerList(timerList ?? '');
    const overlaps = detectJobOverlap({ cron, timers });
    const migrations = cron.slice(0, 3).map(suggestCronMigration);
    return { cron, timers: timers.slice(0, 10), overlaps, migrations };
  }
  override async getMultipathSnapshot() {
    const ll = await cmd('multipath', ['-ll']);
    const maps = parseMultipathLl(ll ?? '');
    const redundancy = assessPathRedundancy(maps);
    const iscsi = await cmd('iscsiadm', ['-m', 'session']);
    return { available: Boolean(ll), maps, redundancy, iscsiSessions: (iscsi?.split('\n').filter(Boolean) ?? []).length };
  }
  override async getHardwarePolicySnapshot() {
    const usbDevs = (await this.getUsbSnapshot()).devices;
    const events = usbDevs.flatMap(d => matchHardwareEvent(d.name));
    return { events, summary: summarizeHardwarePolicies(events) };
  }
}
