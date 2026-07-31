// Clock accuracy, RTC health, chrony source diversity, clock jump events.

export function buildClockAccuracyReport({
  tracking = {},
  sources = {},
  timedatectl = {},
}: {
  tracking?: { offsetMs?: number | null; healthy?: boolean | null; stratum?: number | null; reference?: string | null };
  sources?: { lowDiversity?: boolean; healthyCount?: number };
  timedatectl?: { ntp?: boolean };
} = {}) {
  const offsetMs = tracking.offsetMs;
  const healthy = tracking.healthy ?? (
    typeof offsetMs === 'number' && Number.isFinite(offsetMs) && Math.abs(offsetMs) < 50
  );
  const blockers: string[] = [];
  if (!healthy) blockers.push('Clock offset exceeds 50ms — check NTP sources and network path.');
  if (sources.lowDiversity) blockers.push('Fewer than 3 healthy sources — add pool servers for Falseticker resistance.');
  if (timedatectl.ntp === false) blockers.push('systemd-timesync or chrony NTP client may be disabled.');
  return {
    healthy,
    offsetMs,
    stratum: tracking.stratum,
    reference: tracking.reference,
    sourceCount: sources.healthyCount ?? 0,
    blockers,
    level: healthy && !sources.lowDiversity ? 'ok' : blockers.length > 1 ? 'warning' : 'info',
  };
}

export function assessRtcHealth({
  hwclockDriftSecPerDay = 0,
}: { hwclockDriftSecPerDay?: number } = {}) {
  const drift = Math.abs(hwclockDriftSecPerDay);
  return {
    driftSecPerDay: hwclockDriftSecPerDay,
    needsService: drift > 5,
    level: drift > 30 ? 'critical' : drift > 5 ? 'warning' : 'ok',
    message: drift > 5
      ? `RTC drifting ${drift.toFixed(1)}s/day — CMOS battery may be weak.`
      : 'RTC drift within normal range.',
  };
}

export function parseClockJumpEvents(lines: readonly string[] = []) {
  const jumps: Array<{ raw: string; type: 'makestep' | 'adjust' }> = [];
  for (const line of lines) {
    if (/makestep|clock step|time jump|adjusting system time/i.test(line)) {
      jumps.push({
        raw: line.slice(0, 200),
        type: /makestep/i.test(line) ? 'makestep' : 'adjust',
      });
    }
  }
  return { jumps, count: jumps.length, recent: jumps.slice(-5) };
}

export function advisePtpHardwareTimestamp({
  ethtoolTs = '',
}: { ethtoolTs?: string } = {}) {
  const hwTx = /hardware-transmit/i.test(ethtoolTs);
  const hwRx = /hardware-receive/i.test(ethtoolTs);
  return {
    hwTx,
    hwRx,
    available: hwTx || hwRx,
    chronyDirective: hwRx ? 'hwtimestamp eth0' : null,
    hint: hwRx
      ? 'Hardware RX timestamping available — enable in chrony for sub-microsecond sync.'
      : 'NIC may not expose PHC — software timestamps only.',
  };
}
