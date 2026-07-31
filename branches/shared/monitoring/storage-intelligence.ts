// Pure storage/I/O scheduler/diskstats parsing and recommendations.

export type BlockDeviceClass = 'nvme' | 'ssd' | 'hdd' | 'virtual' | 'unknown';

export interface DiskstatsSnapshot {
  device: string;
  readsCompleted: number;
  readsMerged?: number;
  sectorsRead?: number;
  timeReadingMs: number;
  writesCompleted: number;
  writesMerged?: number;
  sectorsWritten?: number;
  timeWritingMs: number;
  ioInProgress?: number;
  timeIoMs: number;
  weightedTimeIoMs: number;
}

const SCHEDULER_PREFERENCES = Object.freeze({
  nvme: ['none', 'mq-deadline', 'kyber', 'bfq'],
  ssd: ['mq-deadline', 'kyber', 'bfq', 'none'],
  hdd: ['bfq', 'mq-deadline', 'kyber'],
} as const);

export function classifyBlockDevice({
  name,
  rotational,
  model = '',
}: { name: unknown; rotational: unknown; model?: unknown }): BlockDeviceClass {
  const dev = String(name ?? '');
  const modelText = String(model ?? '');
  const rotationalNum = Number(rotational);
  const byName: BlockDeviceClass | null = /^zram|^loop|^ram|^dm-/.test(dev)
    ? 'virtual'
    : dev.startsWith('nvme')
      ? 'nvme'
      : null;
  const byRotation: BlockDeviceClass | null = rotationalNum === 1
    ? 'hdd'
    : rotationalNum === 0
      ? 'ssd'
      : null;
  const byModel: BlockDeviceClass | null = /ssd|nvme/i.test(modelText) ? 'ssd' : null;
  return byName ?? byRotation ?? byModel ?? 'unknown';
}

export function parseSchedulerFile(text: unknown): { readonly active: string | null; readonly available: string[] } {
  const raw = String(text ?? '').trim();
  const active = (/\[([^\]]+)\]/.exec(raw) ?? [])[1] ?? null;
  const available = raw.replaceAll('[', '').replaceAll(']', '').trim().split(/\s+/).filter(Boolean);
  return { active, available };
}

export function recommendScheduler(deviceClass: BlockDeviceClass, available: readonly string[] = []) {
  const prefs = deviceClass in SCHEDULER_PREFERENCES
    ? SCHEDULER_PREFERENCES[deviceClass as keyof typeof SCHEDULER_PREFERENCES]
    : SCHEDULER_PREFERENCES.ssd;
  const suggested = prefs.find(name => available.includes(name)) ?? available[0] ?? null;
  const reasons = {
    nvme: 'NVMe devices have deep native queueing — the none scheduler avoids extra kernel overhead.',
    ssd: 'mq-deadline balances latency and throughput on SATA SSDs.',
    hdd: 'bfq preserves interactive responsiveness under rotational-disk seek load.',
    virtual: 'Virtual block devices inherit queueing behavior from their backing storage.',
    unknown: 'mq-deadline is a safe default when device class is uncertain.',
  };
  return {
    suggested,
    reason: reasons[deviceClass] ?? reasons.unknown,
    optimal: suggested && available.includes(suggested) ? suggested === prefs[0] : false,
  };
}

export function parseDiskstatsLine(line: unknown): DiskstatsSnapshot | null {
  const cols = String(line ?? '').trim().split(/\s+/);
  if (cols.length < 14) return null;
  const device = cols[2];
  if (!device || device.includes(' ')) return null;
  return {
    device,
    readsCompleted: Number.parseInt(cols[3], 10),
    readsMerged: Number.parseInt(cols[4], 10),
    sectorsRead: Number.parseInt(cols[5], 10),
    timeReadingMs: Number.parseInt(cols[6], 10),
    writesCompleted: Number.parseInt(cols[7], 10),
    writesMerged: Number.parseInt(cols[8], 10),
    sectorsWritten: Number.parseInt(cols[9], 10),
    timeWritingMs: Number.parseInt(cols[10], 10),
    ioInProgress: Number.parseInt(cols[11], 10),
    timeIoMs: Number.parseInt(cols[12], 10),
    weightedTimeIoMs: Number.parseInt(cols[13], 10),
  };
}

export function computeIoLatencySnapshot(
  previous: DiskstatsSnapshot | null | undefined,
  current: DiskstatsSnapshot | null | undefined,
  intervalMs: number,
) {
  if (!previous || !current || intervalMs <= 0) return null;
  const readOps = Math.max(0, current.readsCompleted - previous.readsCompleted);
  const writeOps = Math.max(0, current.writesCompleted - previous.writesCompleted);
  const readMs = Math.max(0, current.timeReadingMs - previous.timeReadingMs);
  const writeMs = Math.max(0, current.timeWritingMs - previous.timeWritingMs);
  const weightedMs = Math.max(0, current.weightedTimeIoMs - previous.weightedTimeIoMs);
  const totalOps = readOps + writeOps;
  return {
    device: current.device,
    intervalMs,
    readOps,
    writeOps,
    avgReadLatencyMs: readOps > 0 ? readMs / readOps : 0,
    avgWriteLatencyMs: writeOps > 0 ? writeMs / writeOps : 0,
    avgQueueLatencyMs: totalOps > 0 ? weightedMs / totalOps : 0,
    utilPercent: Math.min(
      100,
      Math.max(0, ((current.timeIoMs - previous.timeIoMs) / intervalMs) * 100),
    ),
  };
}

export function computeDiskstatsLatencyBatch(
  previous: ReadonlyMap<string, DiskstatsSnapshot>,
  diskstatsText: unknown,
  intervalMs: number,
) {
  const current = new Map<string, DiskstatsSnapshot>();
  const samples: NonNullable<ReturnType<typeof computeIoLatencySnapshot>>[] = [];
  for (const line of String(diskstatsText ?? '').split('\n')) {
    const snapshot = parseDiskstatsLine(line);
    if (!snapshot || /^(loop|ram|zram)/.test(snapshot.device)) continue;
    current.set(snapshot.device, snapshot);
    const prior = previous.get(snapshot.device);
    const latency = computeIoLatencySnapshot(prior, snapshot, intervalMs);
    if (latency) samples.push(latency);
  }
  return { current, samples };
}

export function parseFstrimTimerStatus({
  isActive,
  lastRun,
  nextRun,
}: { isActive?: unknown; lastRun?: unknown; nextRun?: unknown }) {
  const active = isActive === true || isActive === 'active';
  return {
    active,
    lastRun: typeof lastRun === 'string' ? lastRun : null,
    nextRun: typeof nextRun === 'string' ? nextRun : null,
    healthy: active,
    hint: active
      ? null
      : 'fstrim.timer is not active — SSD free blocks may not be reclaimed on schedule.',
  };
}

export function parseFilefragSummary(text: unknown) {
  const raw = String(text ?? '');
  const extentMatch = /(\d+)\s+extent/.exec(raw);
  const scoreMatch = /best:\s*([\d.]+)/i.exec(raw);
  return {
    extents: extentMatch ? Number.parseInt(extentMatch[1], 10) : null,
    fragmentationScore: scoreMatch ? Number.parseFloat(scoreMatch[1]) : null,
    needsAttention: scoreMatch ? Number.parseFloat(scoreMatch[1]) < 0.9 : false,
  };
}
