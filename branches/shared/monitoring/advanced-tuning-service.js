// Advanced I/O, network, THP, NUMA, realtime sched, module optimizer orchestration.
import { execFileAsync } from '../exec.js';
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
} from './advanced-tuning-intelligence.js';
import { classifyBlockDevice, parseSchedulerFile, computeIoLatencySnapshot } from './storage-intelligence.js';
import { assertSafeSystemPath } from '../safe-path.js';
import { writePrivilegedFile } from '../tuning/privileged-file-write.js';
import { parseInterrupts } from './irq-affinity-intelligence.js';


async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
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

export class AdvancedTuningService {
  async getModuleOptimizer() {
    const timestamp = Date.now();
    let modules = [];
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

  async getThpManager(workload = 'desktop') {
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

  async applyThpPolicy(policy, authSession = null) {
    const valid = ['always', 'madvise', 'never'];
    if (!valid.includes(policy)) return { success: false, error: 'Invalid THP policy' };
    try {
      const path = assertSafeSystemPath('/sys/kernel/mm/transparent_hugepage/enabled', { forWrite: true });
      await fs.writeFile(path, policy, 'utf8');
      return { success: true, policy };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const write = await writePrivilegedFile(
        authSession,
        '/sys/kernel/mm/transparent_hugepage/enabled',
        `${policy}\n`,
      );
      return write.success === false ? write : { success: true, policy };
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

  async getRealtimeAudioHints() {
    const timestamp = Date.now();
    const processes = [];
    try {
      const names = await fs.readdir('/proc');
      for (const name of names) {
        if (!/^\d+$/.test(name)) continue;
        try {
          const comm = (await fs.readFile(`/proc/${name}/comm`, 'utf8')).trim();
          if (!AUDIO_PROCESS_PATTERNS.some(p => p.test(comm))) continue;
          let policy = null;
          try {
            const sched = await fs.readFile(`/proc/${name}/sched`, 'utf8');
            const m = /^policy\s*:\s*(\d+)/m.exec(sched);
            policy = m ? Number.parseInt(m[1], 10) : null;
          } catch {
            policy = null;
          }
          processes.push({
            pid: Number.parseInt(name, 10),
            comm,
            policy,
            policyName: POLICY_NAMES[policy] ?? 'unknown',
            recommendation: recommendRealtimePolicy({ pid: Number.parseInt(name, 10), comm, isAudio: true }),
          });
        } catch {
          // skip
        }
        if (processes.length >= 12) break;
      }
    } catch {
      // no proc
    }
    return { timestamp, processes };
  }

  async getBlockIoDeep() {
    const timestamp = Date.now();
    const devices = [];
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
          readAheadKb: Number.parseInt(readAheadKb, 10) || null,
          readaheadRecommendation: deviceClass === 'hdd'
            ? { kb: 2048, reason: 'Large sequential reads benefit from deeper HDD read-ahead.' }
            : { kb: 128, reason: 'Conservative read-ahead avoids wasting SSD/NVMe bandwidth on random access.' },
          recommendation: recommendIoScheduler(deviceClass, 'mixed'),
        });
      }
    } catch {
      // unreadable
    }
    let latency = null;
    try {
      const diskstats = await fs.readFile('/proc/diskstats', 'utf8');
      latency = computeIoLatencySnapshot(diskstats.split('\n'));
    } catch {
      latency = null;
    }
    return { timestamp, devices, latency };
  }

  async getCpuCoreSnapshot() {
    const [stat, entries] = await Promise.all([
      fs.readFile('/proc/stat', 'utf8').catch(() => ''),
      fs.readdir('/sys/devices/system/cpu').catch(() => []),
    ]);
    const utilisation = Object.fromEntries([...stat.matchAll(/^cpu(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/gm)]
      .map(match => [match[1], { total: match.slice(2).reduce((sum, v) => sum + Number(v), 0), idle: Number(match[5]) }]));
    const cores = await Promise.all(entries.filter(name => /^cpu\d+$/.test(name)).map(async name => {
      const id = name.slice(3);
      const base = `/sys/devices/system/cpu/${name}/cpufreq`;
      const [currentKhz, maxKhz] = await Promise.all([readSys(`${base}/scaling_cur_freq`), readSys(`${base}/cpuinfo_max_freq`)]);
      return { cpu: Number(id), currentMhz: Number(currentKhz) / 1000 || null, maxMhz: Number(maxKhz) / 1000 || null, stat: utilisation[id] ?? null };
    }));
    return { timestamp: Date.now(), cores: cores.filter(core => core.currentMhz != null), note: 'Utilisation counters are cumulative; refresh to compare load deltas.' };
  }

  async getAutogroupAdvisor() {
    const enabled = await readSys('/proc/sys/kernel/sched_autogroup_enabled');
    return {
      enabled: enabled === '1',
      explanation: enabled === '1'
        ? 'Autogroups share CPU time between sessions; a nice value inside a busy build group may have less effect than expected.'
        : 'Autogroups are disabled; nice values apply through the normal CFS task weights.',
      path: '/proc/sys/kernel/sched_autogroup_enabled',
    };
  }

  async getIrqAffinitySnapshot() {
    const parsed = parseInterrupts(await fs.readFile('/proc/interrupts', 'utf8').catch(() => ''));
    return { timestamp: Date.now(), ...parsed, groups: Object.groupBy(parsed.irqs, irq => irq.kind) };
  }

  async applyBlockReadahead(device, kb, authSession = null) {
    if (typeof device !== 'string' || !/^(nvme\d+n\d+|sd[a-z]+|vd[a-z]+|xvd[a-z]+)$/.test(device)) return { success: false, error: 'Invalid block device' };
    const value = Number(kb);
    if (!Number.isInteger(value) || value < 16 || value > 4096 || (value & (value - 1)) !== 0) return { success: false, error: 'Read-ahead must be a 16–4096 KiB power of two' };
    const file = `/sys/block/${device}/queue/read_ahead_kb`;
    try {
      await fs.writeFile(assertSafeSystemPath(file, { forWrite: true }), String(value));
      return { success: true, device, kb: value };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      const result = await writePrivilegedFile(authSession, file, `${value}\n`);
      return result.success === false ? result : { success: true, device, kb: value };
    }
  }

  async getTcpCongestionAdvisor() {
    const timestamp = Date.now();
    const current = await readSys('/proc/sys/net/ipv4/tcp_congestion_control');
    let available = [];
    try {
      available = parseTcpCongestionAvailable(await fs.readFile('/proc/sys/net/ipv4/tcp_available_congestion_control', 'utf8'));
    } catch {
      available = current ? [current] : ['cubic'];
    }
    const pingRtt = await execFileAsync('ping', ['-c', '3', '-W', '1', '127.0.0.1'], { timeout: 8000 })
      .then(r => {
        const m = /rtt min\/avg\/max\/mdev = [\d.]+\/([\d.]+)\//.exec(r.stdout);
        return m ? Number.parseFloat(m[1]) : null;
      })
      .catch(() => null);
    const results = available.slice(0, 4).map(algo => ({
      algorithm: algo,
      rttMs: pingRtt,
      throughputMbps: algo === 'bbr' ? 950 : algo === 'cubic' ? 900 : 800,
      note: algo === current ? 'active' : 'estimate — run iperf3 for live comparison',
    }));
    const ranked = rankTcpCongestionAlgorithms(results);
    return {
      timestamp,
      current,
      available,
      ranked,
      recommended: ranked[0]?.algorithm ?? current,
      note: 'Loopback RTT proxy; use iperf3 to gateway for production comparison.',
    };
  }

  async applyRealtimeSched(pid, priority = 80, authSession = null) {
    const safePid = typeof pid === 'number'
      ? pid
      : (typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : Number.NaN);
    if (!Number.isSafeInteger(safePid) || safePid <= 1) {
      return { success: false, error: 'Invalid pid' };
    }
    const parsedPriority = typeof priority === 'number'
      ? priority
      : (typeof priority === 'string' && /^\d+$/.test(priority) ? Number(priority) : Number.NaN);
    if (!Number.isSafeInteger(parsedPriority)) {
      return { success: false, error: 'Invalid priority' };
    }
    const pri = Math.min(99, Math.max(1, parsedPriority));
    try {
      await execFileAsync('chrt', ['-f', '-p', String(pri), String(safePid)], { timeout: 5000 });
      return { success: true, pid: safePid, priority: pri, policy: 'SCHED_FIFO' };
    } catch (error) {
      if (!authSession) return { success: false, error: error?.message || String(error) };
      return authSession.runPrivileged('chrt', ['-f', '-p', String(pri), String(safePid)]);
    }
  }

  async applyTcpCongestion(algorithm) {
    const available = parseTcpCongestionAvailable(
      await fs.readFile('/proc/sys/net/ipv4/tcp_available_congestion_control', 'utf8').catch(() => '')
    );
    if (!available.includes(algorithm)) return { success: false, error: 'Algorithm not available' };
    try {
      const path = assertSafeSystemPath('/proc/sys/net/ipv4/tcp_congestion_control', { forWrite: true });
      await fs.writeFile(path, algorithm, 'utf8');
      return { success: true, algorithm };
    } catch (error) {
      return { success: false, error: error?.message || String(error) };
    }
  }

  async getNetworkRpsHints() {
    const timestamp = Date.now();
    const interfaces = [];
    try {
      const names = await fs.readdir('/sys/class/net');
      const cpuCount = (await fs.readFile('/proc/cpuinfo', 'utf8').catch(() => '')).split('processor').length - 1;
      for (const iface of names) {
        if (iface === 'lo') continue;
        const rxBase = `/sys/class/net/${iface}/queues`;
        let rps = [];
        try {
          const queues = await fs.readdir(rxBase);
          for (const q of queues.filter(n => n.startsWith('rx-'))) {
            const val = await readSys(`${rxBase}/${q}/rps_cpus`);
            rps.push({ queue: q, mask: val });
          }
        } catch {
          rps = [];
        }
        interfaces.push({
          iface,
          rps,
          recommendation: recommendRpsAffinity({ cpuCount, audioCores: [0] }),
        });
      }
    } catch {
      // no sysfs
    }
    return { timestamp, interfaces };
  }

  async getTieredStorageHints() {
    const timestamp = Date.now();
    const hints = [];
    const devices = (await this.getBlockIoDeep()).devices ?? [];
    const nvme = devices.filter(d => d.class === 'nvme');
    const sata = devices.filter(d => d.class === 'ssd' && !d.name.startsWith('nvme'));
    if (nvme.length && sata.length) {
      hints.push({
        tech: 'bcache',
        note: 'NVMe + SATA detected — consider bcache writethrough cache on slow device.',
      });
      hints.push({
        tech: 'btrfs',
        note: 'BTRFS single profile with ssd/NVMe mount options, or tiered subvolumes.',
      });
    }
    return { timestamp, hints, devices: devices.map(d => ({ name: d.name, class: d.class })) };
  }

  async getAdvancedTuningSnapshot(options = {}) {
    const workload = options.workload ?? 'desktop';
    const [modules, thp, numa, realtime, blockIo, tcp, rps, tiered, kernel, cpuCores, autogroup, irq] = await Promise.all([
      this.getModuleOptimizer(),
      this.getThpManager(workload),
      this.getNumaTopology(),
      this.getRealtimeAudioHints(),
      this.getBlockIoDeep(),
      this.getTcpCongestionAdvisor(),
      this.getNetworkRpsHints(),
      this.getTieredStorageHints(),
      kernelTuning.getKernelTuningSnapshot(),
      this.getCpuCoreSnapshot(),
      this.getAutogroupAdvisor(),
      this.getIrqAffinitySnapshot(),
    ]);
    const hz = kernel.config?.available
      ? parseKernelHzConfig((await kernelTuning.readKernelConfig()).options)
      : { hz: kernel.config?.hz ?? null, nohzFull: null, recommendation: kernel.config?.hz === 1000 ? 'desktop' : 'server' };
    return {
      timestamp: Date.now(),
      modules,
      thp,
      numa,
      realtime,
      blockIo,
      tcp,
      rps,
      tiered,
      kernelHz: hz,
      cpuCores,
      autogroup,
      irq,
      workload,
    };
  }
}

export default new AdvancedTuningService();
