// Split ops continuation.
import { AdvancedTuningNet } from './advanced-tuning-net.js';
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

export class AdvancedTuningOps extends AdvancedTuningNet {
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
    const groups: Partial<Record<IrqKind, ParsedIrq[]>> = {};
    for (const irq of parsed.irqs) (groups[irq.kind] ??= []).push(irq);
    return { timestamp: Date.now(), ...parsed, groups };
  }
  async applyBlockReadahead(
    device: unknown,
    kb: unknown,
    authSession: PrivilegedCommandRunner | null = null,
  ) {
    if (typeof device !== 'string' || !/^(nvme\d+n\d+|sd[a-z]+|vd[a-z]+|xvd[a-z]+)$/.test(device)) return { success: false, error: 'Invalid block device' };
    const value = Number(kb);
    if (!Number.isInteger(value) || value < 16 || value > 4096 || (value & (value - 1)) !== 0) return { success: false, error: 'Read-ahead must be a 16–4096 KiB power of two' };
    const file = `/sys/block/${device}/queue/read_ahead_kb`;
    try {
      await fs.writeFile(assertSafeSystemPath(file, { forWrite: true }), String(value));
      return { success: true, device, kb: value };
    } catch (error) {
      if (!authSession) return { success: false, error: sanitizeErrorMessage(error) };
      const result = await writePrivilegedFile(authSession, file, `${value}\n`);
      return result.success === false ? result : { success: true, device, kb: value };
    }
  }
  async getAdvancedTuningSnapshot(options: { workload?: string } = {}) {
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
