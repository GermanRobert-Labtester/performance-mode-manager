// Systemd timer visualization, watchdog coverage, and service resilience templates.

export function parseSystemdTimerList(text) {
  const timers = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\S+\.timer)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (!m || m[1] === 'UNIT') continue;
    timers.push({
      unit: m[1],
      next: m[2],
      left: m[3],
      last: m[4],
      missed: m[2] === 'n/a' && m[4] !== 'n/a',
    });
  }
  return timers;
}

export function detectMissedTimerRuns(timers = []) {
  return timers.filter(t => t.missed || (t.next === 'n/a' && t.last !== 'n/a'));
}

export function analyzeWatchdogCoverage(units = []) {
  const withWatchdog = [];
  const without = [];
  for (const u of units) {
    if (u.watchdogSec > 0 || u.runtimeWatchdogSec > 0) withWatchdog.push(u);
    else if (u.longRunning) without.push(u);
  }
  return {
    covered: withWatchdog.length,
    uncovered: without.length,
    coveragePercent: units.length ? Math.round((withWatchdog.length / units.length) * 100) : 0,
    uncoveredUnits: without.slice(0, 10).map(u => u.name),
  };
}

export const RESILIENCE_TEMPLATES = Object.freeze({
  daemon: {
    Restart: 'on-failure',
    RestartSec: '5s',
    WatchdogSec: '30s',
    StartLimitBurst: 5,
    StartLimitIntervalSec: 300,
  },
  oneshot: {
    Restart: 'no',
    RemainAfterExit: 'yes',
  },
  socketActivated: {
    Restart: 'on-failure',
    SocketActivation: true,
  },
});

export function suggestServiceResilience(unitName = '', unitType = 'daemon') {
  const template = RESILIENCE_TEMPLATES[unitType] ?? RESILIENCE_TEMPLATES.daemon;
  const dropin = Object.entries(template)
    .filter(([k]) => k !== 'SocketActivation')
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  return {
    unit: unitName,
    unitType,
    template,
    dropinPreview: `[Service]\n${dropin}`,
    socketActivation: template.SocketActivation ?? false,
    confidence: 0.8,
    sideEffects: ['Watchdog requires daemon sd_notify support'],
  };
}

export function parseUnitWatchdogProps(text) {
  const raw = String(text ?? '');
  const runtime = /RuntimeWatchdogSec=(\S+)/.exec(raw)?.[1] ?? null;
  const reboot = /RebootWatchdogSec=(\S+)/.exec(raw)?.[1] ?? null;
  const restart = /Restart=(\S+)/.exec(raw)?.[1] ?? null;
  const restartSec = /RestartSec=(\S+)/.exec(raw)?.[1] ?? null;
  const watchdogSecRaw = /WatchdogSec=(\S+)/.exec(raw)?.[1] ?? null;
  const watchdogSec = Number.parseInt(runtime ?? watchdogSecRaw ?? '0', 10);
  return {
    runtimeWatchdogSec: runtime,
    rebootWatchdogSec: reboot,
    restart,
    restartSec,
    watchdogSec: Number.isFinite(watchdogSec) ? watchdogSec : 0,
  };
}

export function parseFailedUnits(text) {
  const units = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 2 || cols[0] === 'UNIT') continue;
    units.push({ unit: cols[0], load: cols[1], active: cols[2], sub: cols[3], description: cols.slice(4).join(' ') });
  }
  return units;
}

export function parseJournalDiskUsage(text) {
  const archived = /Archived and active journals take up (\S+) in the file system/.exec(String(text ?? ''));
  return {
    usage: archived?.[1] ?? null,
    suggestion: archived ? 'Tune SystemMaxUse in /etc/systemd/journald.conf if disk pressure is high.' : null,
  };
}

export function findSocketActivationCandidates(services = []) {
  return services
    .filter(s => s.active && !s.socketActivated && /ssh|cups|nginx|apache|docker/i.test(s.name ?? ''))
    .slice(0, 5)
    .map(s => ({
      service: s.name,
      socketUnit: `${s.name?.replace(/\.service$/, '')}.socket`,
      benefit: 'Start on first connection — reduces boot-time work.',
    }));
}