// Live boot/initramfs optimization reads and dracut conf generation.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import path from 'path';
import { parseSystemdAnalyzeTime } from './boot-intelligence.js';
import { parseDracutConf } from './config-intelligence.js';
import {
  parseHardwareInventory,
  generateOptimizedDracutConf,
  adviseHostonlyMode,
  buildCompressionPareto,
  parseMicrocodeStatus,
  extractInitrdMetrics,
  pruneDracutModules,
  type HardwareInventory,
} from './boot-optimization-intelligence.js';

type ExecFileFn = typeof execFileAsync;
type DmiField = 'chassis_type' | 'product_name' | 'sys_vendor';
type DmiFields = Record<DmiField, string | null>;

async function readDmiFields(): Promise<DmiFields> {
  const fields: readonly DmiField[] = ['chassis_type', 'product_name', 'sys_vendor'];
  const dmi: DmiFields = { chassis_type: null, product_name: null, sys_vendor: null };
  for (const f of fields) {
    try {
      dmi[f] = (await fs.readFile(`/sys/class/dmi/id/${f}`, 'utf8')).trim();
    } catch {
      dmi[f] = null;
    }
  }
  return dmi;
}

export class BootOptimizationService {
  constructor(private readonly execFn: ExecFileFn = execFileAsync) {}

  async collectHardware(): Promise<HardwareInventory> {
    const hasLspci = await commandAvailable('lspci', this.execFn);
    const [lspci, mounts, cpuInfo, dmi] = await Promise.all([
      hasLspci ? this.execFn('lspci', ['-nn'], { timeout: 12_000 }).then(r => r.stdout).catch(() => '') : '',
      fs.readFile('/proc/mounts', 'utf8').catch(() => ''),
      fs.readFile('/proc/cpuinfo', 'utf8').catch(() => ''),
      readDmiFields(),
    ]);
    return parseHardwareInventory({ lspci, mounts, cpuInfo, dmi });
  }

  async getInitrdImageInfo() {
    const timestamp = Date.now();
    let initrdPath: string | null = null;
    let sizeMb: number | null = null;
    try {
      const kernel = (await fs.readFile('/proc/sys/kernel/osrelease', 'utf8')).trim();
      if (!/^[A-Za-z0-9._+-]{1,128}$/.test(kernel)) return { timestamp, initrdPath, sizeMb };
      const candidates = [
        `/boot/initramfs-${kernel}.img`,
        `/boot/initrd.img-${kernel}`,
        `/boot/initramfs-linux.img`,
      ];
      for (const candidate of candidates) {
        try {
          const stat = await fs.stat(candidate);
          initrdPath = candidate;
          sizeMb = stat.size / (1024 * 1024);
          break;
        } catch {
          // try next
        }
      }
      if (!initrdPath) {
        const bootFiles = await fs.readdir('/boot').catch(() => []);
        const kernelBase = kernel.split('-')[0] ?? kernel;
        const match = bootFiles.find(f => /initramfs|initrd/i.test(f) && f.includes(kernelBase));
        if (match) {
          const stat = await fs.stat(path.join('/boot', match));
          initrdPath = path.join('/boot', match);
          sizeMb = stat.size / (1024 * 1024);
        }
      }
    } catch {
      // unreadable
    }
    return { timestamp, initrdPath, sizeMb };
  }

  async getDracutDirectives(): Promise<Record<string, string>> {
    let directives: Record<string, string> = {};
    try {
      directives = parseDracutConf(await fs.readFile('/etc/dracut.conf', 'utf8'));
    } catch {
      // default
    }
    try {
      const names = await fs.readdir('/etc/dracut.conf.d');
      for (const name of names.filter(entry => /^[A-Za-z0-9_.-]+\.conf$/.test(entry))) {
        Object.assign(directives, parseDracutConf(await fs.readFile(path.join('/etc/dracut.conf.d', name), 'utf8')));
      }
    } catch {
      // none
    }
    return directives;
  }

  async getMicrocodeSnapshot() {
    let ucodeConfText = '';
    try {
      ucodeConfText = await fs.readFile('/etc/dracut.conf.d/ucode.conf', 'utf8');
    } catch {
      try {
        ucodeConfText = await fs.readFile('/etc/dracut.conf.d/99-microcode.conf', 'utf8');
      } catch {
        ucodeConfText = '';
      }
    }
    let loadedRevision: string | null = null;
    try {
      loadedRevision = (await fs.readFile('/sys/devices/system/cpu/microcode/revision', 'utf8')).trim();
    } catch {
      loadedRevision = null;
    }
    let packageVersion: string | null = null;
    if (await commandAvailable('rpm', this.execFn)) {
      try {
        const { stdout } = await this.execFn('rpm', ['-q', 'linux-firmware', 'amd-ucode-firmware'], { timeout: 5000 });
        packageVersion = stdout.trim().split('\n')[0] ?? null;
      } catch {
        packageVersion = null;
      }
    }
    const bootFiles = await fs.readdir('/boot').catch(() => []);
    const amdUcodePresent = bootFiles.some(f => /amd-ucode|microcode/i.test(f));
    return parseMicrocodeStatus({
      ucodeConfText,
      loadedRevision,
      packageVersion,
      amdUcodePresent,
    });
  }

  async getBootOptimizationSnapshot() {
    const timestamp = Date.now();
    const [hardware, initrd, directives, microcode, analyzeTime, analyzeBlame] = await Promise.all([
      this.collectHardware(),
      this.getInitrdImageInfo(),
      this.getDracutDirectives(),
      this.getMicrocodeSnapshot(),
      this.execFn('systemd-analyze', ['time'], { timeout: 8000 }).then(r => r.stdout).catch(() => ''),
      this.execFn('systemd-analyze', ['blame'], { timeout: 12_000 }).then(r => r.stdout).catch(() => ''),
    ]);
    const bootMetrics = extractInitrdMetrics(analyzeBlame, analyzeTime);
    const hostonly = adviseHostonlyMode(hardware);
    const omitModules = pruneDracutModules(hardware);
    const optimizedConf = generateOptimizedDracutConf(hardware, {
      hostonlyMode: hostonly.recommendation.includes('strict') ? 'strict' : 'sloppy',
      compress: directives.compress ?? 'zstd -15',
    });
    const pareto = buildCompressionPareto({
      initrdSizeMb: initrd.sizeMb ?? 45,
      initrdTimeSec: bootMetrics.initrdTimeSec ?? 1.5,
      rootFsType: hardware.rootFs,
      hasNvme: hardware.hasNvme,
    });
    const time = parseSystemdAnalyzeTime(analyzeTime);
    return {
      timestamp,
      hardware,
      initrd,
      directives,
      microcode,
      bootMetrics: { ...bootMetrics, totalBootSec: time.totalSec },
      hostonly,
      omitModules,
      optimizedConf,
      compressionPareto: pareto,
      estimatedInitrdSavingsSec: omitModules.length >= 10 ? 2.5 : omitModules.length >= 5 ? 1.5 : 0.5,
      dracutAvailable: await commandAvailable('dracut', this.execFn),
    };
  }
}

export default new BootOptimizationService();
