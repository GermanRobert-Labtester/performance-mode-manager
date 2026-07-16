// Cron vs systemd timer audit and job success verification.

export function parseCrontabEntries(text, source = 'user') {
  const entries = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/.exec(trimmed);
    if (m) entries.push({ schedule: m[1], command: m[2], source });
  }
  return entries;
}

export function detectJobOverlap({ cron = [], timers = [] } = {}) {
  const overlaps = [];
  const timerCommands = new Set(timers.map(t => t.unit?.replace(/\.timer$/, '')));
  for (const c of cron) {
    const cmdBase = c.command.split(/\s+/)[0];
    for (const t of timers) {
      if (t.unit && c.command.includes(t.unit.replace('.timer', ''))) {
        overlaps.push({ type: 'duplicate', cron: c, timer: t.unit });
      }
    }
    if (timerCommands.has(cmdBase)) overlaps.push({ type: 'possible-duplicate', cron: c, hint: cmdBase });
  }
  return overlaps;
}

export function suggestCronMigration(cronEntry) {
  return {
    from: cronEntry,
    suggestedTimer: `${cronEntry.command.split(/\s+/)[0].replace(/[^\w-]/g, '')}.timer`,
    onCalendar: 'map-from-cron-schedule',
    confidence: 0.65,
    benefits: ['Journal logging', 'dependency control', 'missed-run visibility'],
  };
}

export function verifyTimerJobSuccess({ lastStatus, durationMs, historicalDurations = [] } = {}) {
  const failed = lastStatus != null && lastStatus !== 0;
  let slow = false;
  if (historicalDurations.length >= 3 && Number.isFinite(durationMs)) {
    const sorted = [...historicalDurations].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    slow = durationMs > p90 * 1.5;
  }
  return {
    success: !failed,
    failed,
    slow,
    durationMs,
    level: failed ? 'critical' : slow ? 'warning' : 'ok',
  };
}