// Live boot/initramfs optimization reads and dracut conf generation.
import { execFile } from 'child_process';
import { promisify } from 'util';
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
} from './boot-optimization-intelligence.js';

const execFileAsync = promisify(execFile);

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function readDmiFields() {
  const fields = ['chassis_type', 'product_name', 'sys_vendor'];
  const dmi = {};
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
  async collectHardware() {
    const [lspci, lsusb, mounts, cpuInfo, dmi] = await Promise.all([
      commandAvailable('lspci') ? execFileAsync('lspci', ['-nn'], { timeout: 12_000 }).then(r => r.stdout).catch(() => '') : '',
      commandAvailable('lsusb') ? execFileAsync('lsusb', [], { timeout: 8000 }).then(r => r.stdout).catch(() => '') : '',
      fs.readFile('/proc/mounts', 'utf8').catch(() => ''),
      fs.readFile('/proc/cpuinfo', 'utf8').catch(() => ''),
      readDmiFields(),
    ]);
    return parseHardwareInventory({ lspci, lsusb, mounts, cpuInfo, dmi });
  }

  async getInitrdImageInfo() {
    const timestamp = Date.now();
    let initrdPath = null;
    let sizeMb = null;
    try {
      const kernel = (await fs.readFile('/proc/sys/kernel/osrelease', 'utf8')).trim();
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
        const match = bootFiles.find(f => /initramfs|initrd/i.test(f) && f.includes(kernel.split('-')[0]));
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

  async getDracutDirectives() {
    let directives = {};
    try {
      directives = parseDracutConf(await fs.readFile('/etc/dracut.conf', 'utf8'));
    } catch {
      // default
    }
    try {
      const names = await fs.readdir('/etc/dracut.conf.d');
      for (const name of names) {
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
    let loadedRevision = null;
    try {
      loadedRevision = (await fs.readFile('/sys/devices/system/cpu/microcode/revision', 'utf8')).trim();
    } catch {
      loadedRevision = null;
    }
    let packageVersion = null;
    if (await commandAvailable('rpm')) {
      try {
        const { stdout } = await execFileAsync('rpm', ['-q', 'linux-firmware', 'amd-ucode-firmware'], { timeout: 5000 });
        packageVersion = stdout.trim().split('\n')[0];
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
      execFileAsync('systemd-analyze', ['time'], { timeout: 8000 }).then(r => r.stdout).catch(() => ''),
      execFileAsync('systemd-analyze', ['blame'], { timeout: 12_000 }).then(r => r.stdout).catch(() => ''),
    ]);
    const bootMetrics = extractInitrdMetrics(analyzeBlame, analyzeTime);
    const hostonly = adviseHostonlyMode(hardware);
    const omitModules = pruneDracutModules(hardware);
    const optimizedConf = generateOptimizedDracutConf(hardware, {
      hostonlyMode: hostonly.recommendation.includes('strict') ? 'strict' : 'yes',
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
      dracutAvailable: await commandAvailable('dracut'),
    };
  }
}

export default new BootOptimizationService();