// kiosk-classroom intelligence — features 191–200.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectKioskClassroomIntelligence() {
  try {
  const usbguard = await cmd('which', ['usbguard'], 2_000);
  const sessions = await cmd('loginctl', ['list-sessions', '--no-legend'], 4_000);
  const polkit = await cmd('which', ['pkcheck'], 2_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[191] = guidanceFeature('info', {}, 'Temporary student session manager — disposable local sessions (guidance)', []);
  features[192] = guidanceFeature('info', {}, 'Kiosk application watchdog — relaunch approved app (guidance)', []);
  features[193] = guidanceFeature('info', {}, 'Shared-device cleanup policy — wipe session data at logout (guidance)', []);
  features[194] = guidanceFeature('info', {}, 'Classroom device lock profile — restrict settings (guidance)', []);
  features[195] = guidanceFeature('info', {}, 'Exam session network profile — allowlisted endpoints (guidance)', []);
  features[196] = guidanceFeature('info', {}, 'Per-session storage quota (guidance)', []);
  features[197] = guidanceFeature('info', {}, 'Guest session privacy audit (guidance)', []);
  features[198] = makeFeature(usbguard ? 'ok' : 'info',
    { usbguard: Boolean(usbguard), sessions: (sessions ?? '').slice(0, 400) },
    usbguard ? 'Classroom peripheral allowlist: usbguard present' : 'usbguard not installed for peripheral allowlists', []);
  features[199] = guidanceFeature('info', {}, 'Kiosk escape-path tester — shortcuts/dialogs bypass (guidance)', []);
  features[200] = makeFeature(sessions || polkit ? 'ok' : 'info',
    { polkit: Boolean(polkit) },
    'Shared workstation reset verification scaffold', []);
  return { available: Boolean(usbguard || sessions || polkit), features };
  } catch {
    return emptyCollector();
  }
}
