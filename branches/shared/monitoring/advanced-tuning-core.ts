// Advanced I/O, network, THP, NUMA, realtime sched, module optimizer orchestration.
import { commandAvailable, execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import kernelTuning from './kernel-tuning-service.js';
import {
  parseLsmod,
  suggestModuleBlacklists,
  parseThpState,
  recommendThpPolicy,
  parseNumactlHardware,
  recommendRealtimePolicy,
  parseBlockQueueSysfs,
  recommendIoScheduler,
  parseTcpCongestionAvailable,
  rankTcpCongestionAlgorithms,
  recommendRpsAffinity,
  parseKernelHzConfig,
  AUDIO_PROCESS_PATTERNS,
  POLICY_NAMES,
  THP_POLICIES,
  type ThpPolicy,
} from './advanced-tuning-intelligence.js';
import {
  classifyBlockDevice,
  parseSchedulerFile,
  computeDiskstatsLatencyBatch,
  type BlockDeviceClass,
  type DiskstatsSnapshot,
} from './storage-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { readSys } from '../sys-read.js';
import {
  writePrivilegedFile,
  type PrivilegedCommandRunner,
} from '../tuning/privileged-file-write.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { parseInterrupts, type IrqKind, type ParsedIrq } from './irq-affinity-intelligence.js';

interface BlockIoDevice {
  name: string;
  class: BlockDeviceClass;
  scheduler: string | null;
  nrRequests: number | null;
  ioPoll: boolean;
  ioPollDelayUs: number | null;
  readAheadKb: number | null;
  readaheadRecommendation: { kb: number; reason: string };
  recommendation: { scheduler: string; reason: string };
}

export function isThpPolicy(value: unknown): value is ThpPolicy {
  return typeof value === 'string' && THP_POLICIES.some((policy) => policy === value);
}

export class AdvancedTuningCore {
  protected diskstatsPrevious = new Map<string, DiskstatsSnapshot>();
  protected diskstatsTimestamp: number | null = null;

  async getModuleOptimizer() {
    const timestamp = Date.now();
    let modules: string[] = [];
    try {
      const { stdout } = await execFileAsync('lsmod', [], { timeout: 8000 });
      modules = parseLsmod(stdout);
    } catch {
      modules = [];
    }
    const suggestions = suggestModuleBlacklists(modules, {
      hasNvidiaDriver: await commandAvailable('nvidia-smi'),
      hasFloppy: modules.includes('floppy'),
    });
    return { timestamp, loadedCount: modules.length, suggestions };
  }
  async getThpManager(workload: string = 'desktop') {
    const timestamp = Date.now();
    const [enabled, defrag, scan, sleep] = await Promise.all([
      readSys('/sys/kernel/mm/transparent_hugepage/enabled'),
      readSys('/sys/kernel/mm/transparent_hugepage/defrag'),
      readSys('/sys/kernel/mm/khugepaged/scan_sleep_millisecs'),
      readSys('/sys/kernel/mm/khugepaged/pages_to_scan'),
    ]);
    const state = parseThpState({
      enabled,
      defrag,
      khugepagedScan: scan,
      khugepagedSleep: sleep,
    });
    const recommended = recommendThpPolicy(workload);
    return { timestamp, state, recommended, workload };
  }
  async applyThpPolicy(policy: unknown, authSession: PrivilegedCommandRunner | null = null) {
    if (!isThpPolicy(policy)) {
      return { success: false, error: 'Invalid THP policy' };
    }
    const validPolicy = policy;
    try {
      const path = assertSafeSystemPath('/sys/kernel/mm/transparent_hugepage/enabled', { forWrite: true });
      await fs.writeFile(path, validPolicy, 'utf8');
      return { success: true, policy: validPolicy };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const write = await writePrivilegedFile(
        authSession,
        '/sys/kernel/mm/transparent_hugepage/enabled',
        `${validPolicy}\n`,
      );
      return write.success === false ? write : { success: true, policy: validPolicy };
    }
  }
  async getNumaTopology() {
    const timestamp = Date.now();
    if (!await commandAvailable('numactl')) {
      return { timestamp, available: false, relevant: false, nodeCount: 1 };
    }
    try {
      const { stdout } = await execFileAsync('numactl', ['--hardware'], { timeout: 8000 });
      const parsed = parseNumactlHardware(stdout);
      return { timestamp, available: true, ...parsed };
    } catch {
      return { timestamp, available: true, relevant: false, nodeCount: 1, nodes: [] };
    }
  }
  protected async readSchedPolicy(pid: string): Promise<number | null> {
    try {
      const sched = await fs.readFile(`/proc/${pid}/sched`, 'utf8');
      const m = /^policy\s*:\s*(\d+)/m.exec(sched);
      return m ? Number.parseInt(m[1], 10) : null;
    } catch {
      return null;
    }
  }
  protected async collectAudioProcess(pidName: string): Promise<{
    pid: number;
    comm: string;
    policy: number | null;
    policyName: string;
    recommendation: ReturnType<typeof recommendRealtimePolicy>;
  } | null> {
    try {
      const comm = (await fs.readFile(`/proc/${pidName}/comm`, 'utf8')).trim();
      if (!AUDIO_PROCESS_PATTERNS.some(p => p.test(comm))) return null;
      const policy = await this.readSchedPolicy(pidName);
      const pid = Number.parseInt(pidName, 10);
      return {
        pid,
        comm,
        policy,
        policyName: policy === null ? 'unknown' : POLICY_NAMES[policy] ?? 'unknown',
        recommendation: recommendRealtimePolicy({ pid, comm, isAudio: true }),
      };
    } catch {
      return null;
    }
  }
  async getRealtimeAudioHints() {
    const timestamp = Date.now();
    const processes: Array<{
      pid: number;
      comm: string;
      policy: number | null;
      policyName: string;
      recommendation: ReturnType<typeof recommendRealtimePolicy>;
    }> = [];
    try {
      const names = await fs.readdir('/proc');
      for (const name of names) {
        if (!/^\d+$/.test(name)) continue;
        const entry = await this.collectAudioProcess(name);
        if (entry) processes.push(entry);
        if (processes.length >= 12) break;
      }
    } catch {
      // no proc
    }
    return { timestamp, processes };
  }
  async getBlockIoDeep() {
    const timestamp = Date.now();
    const devices: BlockIoDevice[] = [];
    try {
      const names = await fs.readdir('/sys/block');
      for (const name of names) {
        if (/^(loop|ram|zram|dm-)/.test(name)) continue;
        const base = `/sys/block/${name}`;
        const [schedulerRaw, rotational, nrRequests, poll, pollDelay, model, readAheadKb] = await Promise.all([
          readSys(`${base}/queue/scheduler`),
          readSys(`${base}/queue/rotational`),
          readSys(`${base}/queue/nr_requests`),
          readSys(`${base}/queue/io_poll`),
          readSys(`${base}/queue/io_poll_delay`),
          readSys(`${base}/device/model`).catch(() => null),
          readSys(`${base}/queue/read_ahead_kb`),
        ]);
        const sched = parseSchedulerFile(schedulerRaw ?? '');
        const deviceClass = classifyBlockDevice({ name, rotational, model: model ?? '' });
        const queue = parseBlockQueueSysfs({
          scheduler: sched.active,
          nrRequests,
          poll,
          pollDelay,
        });
        devices.push({
          name,
          class: deviceClass,
          ...queue,
          readAheadKb: Number.parseInt(readAheadKb ?? '', 10) || null,
          readaheadRecommendation: deviceClass === 'hdd'
            ? { kb: 2048, reason: 'Large sequential reads benefit from deeper HDD read-ahead.' }
            : { kb: 128, reason: 'Conservative read-ahead avoids wasting SSD/NVMe bandwidth on random access.' },
          recommendation: recommendIoScheduler(deviceClass, 'mixed'),
        });
      }
    } catch {
      // unreadable
    }
    let latency: ReturnType<typeof computeDiskstatsLatencyBatch>['samples'] = [];
    try {
      const diskstats = await fs.readFile('/proc/diskstats', 'utf8');
      const elapsed = this.diskstatsTimestamp === null ? 0 : timestamp - this.diskstatsTimestamp;
      const batch = computeDiskstatsLatencyBatch(this.diskstatsPrevious, diskstats, elapsed);
      this.diskstatsPrevious = batch.current;
      this.diskstatsTimestamp = timestamp;
      latency = batch.samples;
    } catch {
      latency = [];
    }
    return { timestamp, devices, latency };
  }
  async getCpuCoreSnapshot() {
    const [stat, entries] = await Promise.all([
      fs.readFile('/proc/stat', 'utf8').catch(() => ''),
      fs.readdir('/sys/devices/system/cpu').catch(() => []),
    ]);
    const utilisation: Record<string, { total: number; idle: number }> = Object.fromEntries([...stat.matchAll(/^cpu(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/gm)]
      .map(match => [match[1], { total: match.slice(2).reduce((sum, v) => sum + Number(v), 0), idle: Number(match[5]) }]));
    const cores = await Promise.all(entries.filter(name => /^cpu\d+$/.test(name)).map(async name => {
      const id = name.slice(3);
      const base = `/sys/devices/system/cpu/${name}/cpufreq`;
      const [currentKhz, maxKhz] = await Promise.all([readSys(`${base}/scaling_cur_freq`), readSys(`${base}/cpuinfo_max_freq`)]);
      return { cpu: Number(id), currentMhz: Number(currentKhz) / 1000 || null, maxMhz: Number(maxKhz) / 1000 || null, stat: utilisation[id] ?? null };
    }));
    return { timestamp: Date.now(), cores: cores.filter(core => core.currentMhz != null), note: 'Utilisation counters are cumulative; refresh to compare load deltas.' };
  }
}
