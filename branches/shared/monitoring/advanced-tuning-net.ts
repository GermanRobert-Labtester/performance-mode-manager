// Advanced tuning network / realtime apply methods.
import { AdvancedTuningCore } from './advanced-tuning-core.js';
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

export class AdvancedTuningNet extends AdvancedTuningCore {
  async getTcpCongestionAdvisor() {
    const timestamp = Date.now();
    const current = await readSys('/proc/sys/net/ipv4/tcp_congestion_control');
    let available: string[] = [];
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
  async applyRealtimeSched(
    pid: unknown,
    priority: unknown = 80,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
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
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      return authSession.runPrivileged('chrt', ['-f', '-p', String(pri), String(safePid)]);
    }
  }
  async applyTcpCongestion(algorithm: unknown) {
    const available = parseTcpCongestionAvailable(
      await fs.readFile('/proc/sys/net/ipv4/tcp_available_congestion_control', 'utf8').catch(() => '')
    );
    if (typeof algorithm !== 'string' || !available.includes(algorithm)) {
      return { success: false, error: 'Algorithm not available' };
    }
    try {
      const path = assertSafeSystemPath('/proc/sys/net/ipv4/tcp_congestion_control', { forWrite: true });
      await fs.writeFile(path, algorithm, 'utf8');
      return { success: true, algorithm };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }
  async getNetworkRpsHints() {
    const timestamp = Date.now();
    const interfaces: Array<{
      iface: string;
      rps: Array<{ queue: string; mask: string | null }>;
      recommendation: ReturnType<typeof recommendRpsAffinity>;
    }> = [];
    try {
      const names = await fs.readdir('/sys/class/net');
      const cpuCount = (await fs.readFile('/proc/cpuinfo', 'utf8').catch(() => '')).split('processor').length - 1;
      for (const iface of names) {
        if (iface === 'lo') continue;
        const rxBase = `/sys/class/net/${iface}/queues`;
        let rps: Array<{ queue: string; mask: string | null }> = [];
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
    const hints: Array<{ tech: string; note: string }> = [];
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
}
