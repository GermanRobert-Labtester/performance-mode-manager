// Pure storage/I/O scheduler/diskstats parsing and recommendations.

const SCHEDULER_PREFERENCES = Object.freeze({
  nvme: ['none', 'mq-deadline', 'kyber', 'bfq'],
  ssd: ['mq-deadline', 'kyber', 'bfq', 'none'],
  hdd: ['bfq', 'mq-deadline', 'kyber'],
});

export function classifyBlockDevice({ name, rotational, model = '' }) {
  const dev = String(name ?? '');
  if (/^zram|^loop|^ram|^dm-/.test(dev)) return 'virtual';
  if (dev.startsWith('nvme')) return 'nvme';
  if (Number(rotational) === 1) return 'hdd';
  if (Number(rotational) === 0) return 'ssd';
  if (/ssd|nvme/i.test(model)) return 'ssd';
  return 'unknown';
}

export function parseSchedulerFile(text) {
  const raw = String(text ?? '').trim();
  const active = (/\[([^\]]+)\]/.exec(raw) ?? [])[1] ?? null;
  const available = raw.replaceAll('[', '').replaceAll(']', '').trim().split(/\s+/).filter(Boolean);
  return { active, available };
}

export function recommendScheduler(deviceClass, available = []) {
  const prefs = SCHEDULER_PREFERENCES[deviceClass] ?? SCHEDULER_PREFERENCES.ssd;
  const suggested = prefs.find(name => available.includes(name)) ?? available[0] ?? null;
  const reasons = {
    nvme: 'NVMe devices have deep native queueing — the none scheduler avoids extra kernel overhead.',
    ssd: 'mq-deadline balances latency and throughput on SATA SSDs.',
    hdd: 'bfq preserves interactive responsiveness under rotational-disk seek load.',
    unknown: 'mq-deadline is a safe default when device class is uncertain.',
  };
  return {
    suggested,
    reason: reasons[deviceClass] ?? reasons.unknown,
    optimal: suggested && available.includes(suggested) ? suggested === prefs[0] : false,
  };
}

export function parseDiskstatsLine(line) {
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

export function computeIoLatencySnapshot(previous, current, intervalMs) {
  if (!previous || !current || intervalMs <= 0) return null;
  const readOps = current.readsCompleted - previous.readsCompleted;
  const writeOps = current.writesCompleted - previous.writesCompleted;
  const readMs = current.timeReadingMs - previous.timeReadingMs;
  const writeMs = current.timeWritingMs - previous.timeWritingMs;
  const weightedMs = current.weightedTimeIoMs - previous.weightedTimeIoMs;
  const totalOps = readOps + writeOps;
  return {
    device: current.device,
    intervalMs,
    readOps,
    writeOps,
    avgReadLatencyMs: readOps > 0 ? readMs / readOps : 0,
    avgWriteLatencyMs: writeOps > 0 ? writeMs / writeOps : 0,
    avgQueueLatencyMs: totalOps > 0 ? weightedMs / totalOps : 0,
    utilPercent: Math.min(100, ((current.timeIoMs - previous.timeIoMs) / intervalMs) * 100),
  };
}

export function parseFstrimTimerStatus({ isActive, lastRun, nextRun }) {
  const active = isActive === true || isActive === 'active';
  return {
    active,
    lastRun: lastRun ?? null,
    nextRun: nextRun ?? null,
    healthy: active,
    hint: active
      ? null
      : 'fstrim.timer is not active — SSD free blocks may not be reclaimed on schedule.',
  };
}

export function parseFilefragSummary(text) {
  const raw = String(text ?? '');
  const extentMatch = /(\d+)\s+extent/.exec(raw);
  const scoreMatch = /best:\s*([\d.]+)/i.exec(raw);
  return {
    extents: extentMatch ? Number.parseInt(extentMatch[1], 10) : null,
    fragmentationScore: scoreMatch ? Number.parseFloat(scoreMatch[1]) : null,
    needsAttention: scoreMatch ? Number.parseFloat(scoreMatch[1]) < 0.9 : false,
  };
}