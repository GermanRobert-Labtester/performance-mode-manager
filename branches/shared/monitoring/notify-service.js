// Desktop notifications, and where they should actually go.
//
// The same app runs three ways: a GUI on a KDE desktop, a TUI in a terminal on
// that same desktop, and a TUI over SSH with no display at all. A thermal event
// has to reach the user in all three, and the interesting failure is quiet:
// posting to org.freedesktop.Notifications when there is no session bus does
// not throw, it just goes nowhere. So the route is decided up front from what
// the environment actually offers, rather than tried and hoped for.
//
// Both transports are injected. Electron's Notification lives in main and this
// module is in shared/, so importing it here would drag Electron into the TUI's
// import graph for no reason.
//
// This is the desktop-level complement to branches/gui/notifications.js, which
// owns the in-app toasts. That module is a renderer module — its DND preference
// lives in localStorage, which main cannot read — so the preference is injected
// here rather than re-read. There is still exactly one of it; this just is not
// where it lives.

/** syslog priorities, so `journalctl -p warning` finds what it should. */
const PRIORITY = Object.freeze({ critical: 2, warning: 4, normal: 5, low: 6 });

const DEFAULT_URGENCY = 'normal';

/**
 * Which transport should carry this notification.
 *
 * @param {{ hasDesktop: boolean, env: Record<string, string|undefined> }} options
 *   `hasDesktop` is the caller's answer to "am I a GUI with a working
 *   notification daemon" — in practice `Notification.isSupported()`.
 * @returns {'desktop' | 'journald'}
 */
export function chooseRoute({ hasDesktop, env = {} } = {}) {
  if (!hasDesktop) return 'journald';
  // A display server is the thing a notification daemon needs. SSH_CONNECTION
  // is not consulted: an SSH session with X11 forwarding has a DISPLAY and can
  // show a notification perfectly well, and a local session without one cannot.
  const hasDisplay = Boolean(env.WAYLAND_DISPLAY || env.DISPLAY);
  return hasDisplay ? 'desktop' : 'journald';
}

/**
 * Escape text for a notification body.
 *
 * Bodies reach org.freedesktop.Notifications, which renders a small subset of
 * markup. The text is never ours — it is a unit name, a process command line, a
 * journal line — so a `<b>` in it must display rather than take effect.
 */
export function escapeNotificationBody(text) {
  if (typeof text !== 'string') return '';
  // Ampersand first. The other way round, `<` becomes `&lt;` and then that
  // ampersand gets escaped again into `&amp;lt;`.
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class NotifyService {
  /**
   * @param {object} options
   * @param {{ supported?: boolean, show: Function }} options.desktop
   * @param {{ write: Function }} options.journald
   * @param {() => boolean} [options.isDoNotDisturb] - owned by the renderer's
   *   NotificationManager; injected so there is one preference, not two.
   */
  constructor({ desktop, journald, env = {}, isDoNotDisturb = () => false, logWarn = () => {} } = {}) {
    this.desktop = desktop;
    this.journald = journald;
    this.env = env;
    this.isDoNotDisturb = isDoNotDisturb;
    this.logWarn = logWarn;
  }

  /**
   * @returns {Promise<{ sent: boolean, route?: string }>} Never rejects.
   *   Callers are event handlers — a PSI trigger, a thermal watcher — and a
   *   notification that throws would take the monitoring down with it.
   */
  async notify({ title, body = '', actionLabel = null, urgency = DEFAULT_URGENCY } = {}) {
    if (typeof title !== 'string' || title.trim() === '') {
      this.logWarn('Refusing to post a notification with no title');
      return { sent: false };
    }

    const route = chooseRoute({ hasDesktop: this.desktop?.supported === true, env: this.env });
    // DND asks not to be interrupted; it does not ask to lose the record. The
    // journald line goes out either way, and only the toast is suppressed.
    // Critical is the one exception worth having: the machine is about to shut
    // itself down, and "you asked not to be disturbed" is not the right answer.
    const suppressed = route === 'desktop' && urgency !== 'critical' && this.isDoNotDisturb();

    try {
      if (route === 'desktop' && !suppressed) {
        await this.desktop.show({
          title,
          body: escapeNotificationBody(body),
          actionLabel,
          urgency
        });
        return { sent: true, route: 'desktop' };
      }

      await this.journald.write({
        message: body ? `${title}: ${body}` : title,
        priority: PRIORITY[urgency] ?? PRIORITY.normal
      });
      return { sent: true, route: 'journald' };
    } catch (error) {
      this.logWarn(`Notification failed: ${error?.message ?? error}`);
      return { sent: false };
    }
  }
}

export default NotifyService;
