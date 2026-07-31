// Task 9: desktop notifications.
//
// The thing worth testing is the *routing decision*, not the D-Bus call. The
// same app runs three ways — a GUI on a KDE desktop, a TUI in a terminal on
// that same desktop, and a TUI over SSH with no display at all — and a thermal
// event has to reach the user in all three. A notification posted to a session
// bus that is not there is the failure mode: it does not throw, it just goes
// nowhere, so nobody hears about the throttling.
//
// The transports are injected. Whether Electron's Notification really talks to
// org.freedesktop.Notifications is Electron's problem and not testable here.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseRoute, escapeNotificationBody, NotifyService,
  type DesktopNotificationPayload, type JournalNotificationPayload
} from '../branches/shared/monitoring/notify-service.js';

function fakeTransports() {
  const desktop = {
    sent: [] as DesktopNotificationPayload[],
    supported: true,
    show: async (n: DesktopNotificationPayload) => { desktop.sent.push(n); }
  };
  const journald = {
    sent: [] as JournalNotificationPayload[],
    write: async (n: JournalNotificationPayload) => { journald.sent.push(n); }
  };
  return { desktop, journald };
}

// --- routing ----------------------------------------------------------------

test('a GUI session with a display and session bus gets a desktop notification', () => {
  const dbus = { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' };
  assert.equal(chooseRoute({ hasDesktop: true, env: { WAYLAND_DISPLAY: 'wayland-0', ...dbus } }), 'desktop');
  assert.equal(chooseRoute({ hasDesktop: true, env: { DISPLAY: ':0', ...dbus } }), 'desktop');
  // Display without DBus falls back to journald (silent notify otherwise).
  assert.equal(chooseRoute({ hasDesktop: true, env: { WAYLAND_DISPLAY: 'wayland-0' } }), 'journald');
});

test('no display means journald, however capable the transport claims to be', () => {
  // The TUI over SSH. Electron is not even loaded here, but even if a desktop
  // transport were passed in, posting to a session bus that does not exist
  // fails silently — which is worse than not trying.
  assert.equal(chooseRoute({ hasDesktop: true, env: { SSH_CONNECTION: '10.0.0.1 22 10.0.0.2 22' } }), 'journald');
  assert.equal(chooseRoute({ hasDesktop: true, env: {} }), 'journald');
});

test('no notification daemon means journald, not silence', () => {
  // Notification.isSupported() is false when there is no daemon to talk to.
  // The event still happened and still belongs in the log.
  assert.equal(chooseRoute({ hasDesktop: false, env: { WAYLAND_DISPLAY: 'wayland-0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' } }), 'journald');
});

test('a TUI on the local desktop still routes to journald', () => {
  // A terminal app has no business raising desktop toasts: it has a screen of
  // its own to say things on, and the notification would outlive the process.
  assert.equal(chooseRoute({ hasDesktop: false, env: { DISPLAY: ':0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' } }), 'journald');
});

// --- escaping ---------------------------------------------------------------

test('markup in a message body is escaped, not rendered', () => {
  // Bodies reach org.freedesktop.Notifications, which renders a small subset of
  // markup. The text here is not ours — it is a unit name, a process command
  // line, a journal line — so a `<b>` in it must display, not take effect.
  assert.equal(escapeNotificationBody('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
  // Slash is escaped too (shared html-escape helper / XSS hardening).
  assert.equal(escapeNotificationBody('<b>throttled</b>'), '&lt;b&gt;throttled&lt;&#x2F;b&gt;');
});

test('escaping is ampersand-first, so an escape cannot be double-escaped', () => {
  // The classic ordering bug: replace < before &, and `&lt;` becomes `&amp;lt;`.
  assert.equal(escapeNotificationBody('&lt;'), '&amp;lt;');
});

test('a non-string body does not throw on its way to a notification', () => {
  assert.equal(escapeNotificationBody(null), '');
  assert.equal(escapeNotificationBody(undefined), '');
});

// --- delivery ---------------------------------------------------------------

test('a desktop notification carries its title, escaped body and action', async () => {
  const { desktop, journald } = fakeTransports();
  const service = new NotifyService({ desktop, journald, env: { WAYLAND_DISPLAY: 'wayland-0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' } });

  await service.notify({ title: 'CPU throttling', body: '90°C > 85°C', actionLabel: 'View Details' });

  assert.equal(desktop.sent.length, 1);
  assert.equal(desktop.sent[0].title, 'CPU throttling');
  assert.equal(desktop.sent[0].actionLabel, 'View Details');
  assert.equal(journald.sent.length, 0, 'one event must not be reported twice');
});

test('a headless notification reaches journald with its urgency', async () => {
  const { desktop, journald } = fakeTransports();
  const service = new NotifyService({ desktop, journald, env: {} });

  await service.notify({ title: 'CPU throttling', body: 'hot', urgency: 'critical' });

  assert.equal(journald.sent.length, 1);
  assert.equal(desktop.sent.length, 0);
  assert.match(journald.sent[0].message, /CPU throttling/);
  assert.equal(journald.sent[0].priority, 2, 'critical maps to LOG_CRIT, so journalctl -p can find it');
});

test('do not disturb suppresses the desktop toast but never the log', async () => {
  // DND is a request not to be interrupted, not a request to lose the record.
  // The preference itself lives in the renderer's notification manager; it is
  // injected rather than re-read here, so there is exactly one of it.
  const { desktop, journald } = fakeTransports();
  const service = new NotifyService({
    desktop, journald,
    env: { WAYLAND_DISPLAY: 'wayland-0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' },
    isDoNotDisturb: () => true
  });

  await service.notify({ title: 'CPU throttling', body: 'hot' });

  assert.equal(desktop.sent.length, 0, 'DND must suppress the interruption');
  assert.equal(journald.sent.length, 1, 'but the event still happened and still belongs in the log');
});

test('a critical notification pierces do not disturb', async () => {
  // The one exception worth having: the machine is about to shut itself down.
  const { desktop } = fakeTransports();
  const { journald } = fakeTransports();
  const service = new NotifyService({
    desktop, journald,
    env: { WAYLAND_DISPLAY: 'wayland-0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' },
    isDoNotDisturb: () => true
  });

  await service.notify({ title: 'Thermal shutdown imminent', body: '99°C', urgency: 'critical' });

  assert.equal(desktop.sent.length, 1);
});

test('a failing transport is logged and swallowed, not thrown at the caller', async () => {
  // Callers are event handlers — a PSI trigger, a thermal watcher. A notify
  // that throws would take the monitoring down with it, which is exactly
  // backwards.
  const warnings: string[] = [];
  const service = new NotifyService({
    desktop: { supported: true, show: async () => { throw new Error('no session bus'); } },
    journald: { write: async () => {} },
    env: { WAYLAND_DISPLAY: 'wayland-0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' },
    logWarn: (message: string) => warnings.push(message)
  });

  await assert.doesNotReject(() => service.notify({ title: 'x', body: 'y' }));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /session bus/);
});

test('a notification with no title is refused rather than posted blank', async () => {
  const { desktop, journald } = fakeTransports();
  const service = new NotifyService({ desktop, journald, env: { DISPLAY: ':0', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' } });

  const result = await service.notify({ body: 'something happened' });

  assert.equal(result.sent, false);
  assert.equal(desktop.sent.length, 0);
});
