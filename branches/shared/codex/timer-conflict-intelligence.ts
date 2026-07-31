// systemd timer conflict and I/O overlap detector.

export interface TimerUnit {
  readonly unit: string;
  readonly onCalendar: string | null;
  readonly onBootSec: string | null;
  readonly randomizedDelaySec: string | null;
  readonly persistent: string | null;
  readonly nextElapse: string | null;
}

export interface TimerConflict {
  readonly bucket: number;
  readonly units: string[];
  readonly severity: 'warning' | 'critical';
  readonly reason: string;
  readonly psiEvidence?: true;
}

export function parseTimerUnitShow(text: unknown, unitName: string): TimerUnit {
  const get = (key: string): string | null => {
    const m = new RegExp(`^${key}=(.+)$`, 'm').exec(String(text ?? ''));
    return m ? m[1].trim() : null;
  };
  return {
    unit: unitName,
    onCalendar: get('OnCalendar'),
    onBootSec: get('OnBootSec'),
    randomizedDelaySec: get('RandomizedDelaySec'),
    persistent: get('Persistent'),
    nextElapse: get('NextElapseUSecRealtime') ?? get('NextElapseUSecMonotonic'),
  };
}

export function calendarToMinuteBucket(onCalendar: string | null = ''): number | null {
  const cal = String(onCalendar ?? '').trim();
  if (!cal || cal === '*-*-* *:*:00') return null;
  const daily = /\*-\*-\*\s+(\d{2}):(\d{2})/.exec(cal);
  if (daily) return Number.parseInt(daily[1], 10) * 60 + Number.parseInt(daily[2], 10);
  const hourly = /hourly/i.test(cal) ? 0 : null;
  return hourly;
}

export function detectTimerOverlaps(timers: readonly TimerUnit[] = []): TimerConflict[] {
  const buckets = new Map<number, TimerUnit[]>();
  for (const timer of timers) {
    const bucket = calendarToMinuteBucket(timer.onCalendar);
    if (bucket == null) continue;
    const list = buckets.get(bucket) ?? [];
    list.push(timer);
    buckets.set(bucket, list);
  }
  const conflicts: TimerConflict[] = [];
  for (const [bucket, group] of buckets) {
    if (group.length < 2) continue;
    const noJitter = group.filter(t => !t.randomizedDelaySec || t.randomizedDelaySec === '0');
    if (noJitter.length >= 2) {
      conflicts.push({
        bucket,
        units: group.map(t => t.unit),
        severity: 'warning',
        reason: 'Multiple timers fire at the same calendar time without RandomizedDelaySec',
      });
    }
  }
  return conflicts;
}

export function suggestTimerFixes(conflicts: readonly TimerConflict[] = []) {
  return conflicts.map(c => ({
    units: c.units,
    fix: `Add RandomizedDelaySec=1h to one of: ${c.units.join(', ')}`,
    alternative: 'Stagger OnCalendar expressions by 30 minutes',
  }));
}

export function correlateTimerPsi(
  conflicts: readonly TimerConflict[] = [],
  psiIoAvg10: number | null = null,
): TimerConflict[] {
  if (typeof psiIoAvg10 !== 'number' || !Number.isFinite(psiIoAvg10) || psiIoAvg10 < 10) {
    return [...conflicts];
  }
  return conflicts.map(c => ({
    ...c,
    psiEvidence: true,
    severity: 'critical',
    reason: `${c.reason} — PSI I/O pressure ${psiIoAvg10.toFixed(1)}% suggests historical co-firing impact`,
  }));
}
