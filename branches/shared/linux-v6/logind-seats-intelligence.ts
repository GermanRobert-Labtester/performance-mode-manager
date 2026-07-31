// logind-seats intelligence — features 91–100.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectLogindSeatsIntelligence() {
  try {
  const sessions = await cmd('loginctl', ['list-sessions', '--no-legend'], 5_000);
  const seats = await cmd('loginctl', ['list-seats', '--no-legend'], 4_000);
  const users = await cmd('loginctl', ['list-users', '--no-legend'], 4_000);
  const inhibitors = await cmd('systemd-inhibit', ['--list'], 5_000);
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-u', 'systemd-logind', '-n', '40'], 8_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const sessionLines = (sessions ?? '').split('\n').filter(Boolean);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[91] = makeFeature(sessions || seats ? 'ok' : 'info',
    { sessions: sessionLines.slice(0, 20), seats: (seats ?? '').trim(), users: (users ?? '').trim() },
    sessionLines.length ? `Session topology: ${sessionLines.length} session(s)` : 'loginctl unavailable', []);
  features[92] = guidanceFeature('info', {}, 'Seat assignment manager — assign input/display to seats (guidance)', []);
  features[93] = makeFeature(inhibitors ? 'ok' : 'info',
    { inhibitors: (inhibitors ?? '').slice(0, 1200) },
    inhibitors ? 'Session inhibitor inspector via systemd-inhibit --list' : 'No inhibitor list', []);
  features[94] = makeFeature(sessionLines.length > 8 ? 'warning' : 'ok',
    { count: sessionLines.length },
    sessionLines.length > 8 ? 'Orphaned session detector: many concurrent sessions' : 'Session count looks normal', []);
  features[95] = guidanceFeature('info', { cmd: 'loginctl enable-linger / disable-linger' },
    'User lingering manager (guidance)', []);
  features[96] = guidanceFeature('info', {}, 'Fast user-switch health check — blocked resources (guidance)', []);
  features[97] = guidanceFeature('info', {}, 'Session environment diff — graphical vs shell (guidance)', []);
  features[98] = makeFeature(lines.length ? 'ok' : 'info',
    { events: lines.slice(-15) }, 'Login session timeline sample from logind journal', []);
  features[99] = guidanceFeature('info', {}, 'Multi-seat setup wizard (guidance)', []);
  features[100] = guidanceFeature('info', {}, 'Session cleanup assistant — terminate stale processes (guidance)', []);
  return { available: Boolean(sessions || seats || inhibitors), features };
  } catch {
    return emptyCollector();
  }
}
