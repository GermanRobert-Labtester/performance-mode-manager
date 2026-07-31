// notifications intelligence — features 131–140.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectNotificationsIntelligence() {
  try {
  const notif = await cmd('busctl', ['status', 'org.freedesktop.Notifications'], 4_000);
  const caps = await cmd('busctl', ['call', 'org.freedesktop.Notifications', '/org/freedesktop/Notifications', 'org.freedesktop.Notifications', 'GetCapabilities'], 5_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[131] = guidanceFeature('info', { path: '~/.config/performance-mode-manager/notification-history.json' },
    'Notification history center — store with app attribution (guidance)', []);
  features[132] = guidanceFeature('info', {}, 'Notification flood detector (guidance)', []);
  features[133] = guidanceFeature('info', {}, 'Per-application quiet hours (guidance)', []);
  features[134] = guidanceFeature('info', {}, 'Notification action tester — buttons/callbacks (guidance)', []);
  features[135] = makeFeature(notif || caps ? 'ok' : 'info',
    { status: (notif ?? '').slice(0, 300), capabilities: (caps ?? '').slice(0, 600) },
    caps || notif ? 'Notification server inspector — daemon present' : 'No notification server on session bus', []);
  features[136] = guidanceFeature('info', {}, 'Critical notification auditor — bypass quiet modes (guidance)', []);
  features[137] = guidanceFeature('info', {}, 'Notification routing rules (guidance)', []);
  features[138] = guidanceFeature('info', {}, 'Notification latency monitor (guidance)', []);
  features[139] = guidanceFeature('info', {}, 'Stale notification cleaner (guidance)', []);
  features[140] = guidanceFeature('info', {}, 'Notification diagnostic timeline (guidance)', []);
  return { available: Boolean(notif || caps), features };
  } catch {
    return emptyCollector();
  }
}
