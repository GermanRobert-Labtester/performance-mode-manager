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

import { escapeHtml } from '../html-escape.js';

export type NotificationUrgency = 'critical' | 'warning' | 'normal' | 'low';
export type NotificationRoute = 'desktop' | 'journald';

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  actionLabel: string | null;
  urgency: NotificationUrgency;
}

export interface JournalNotificationPayload {
  message: string;
  priority: number;
}

export interface NotifyResult {
  sent: boolean;
  route?: NotificationRoute;
}

export interface NotifyServiceOptions {
  desktop?: { readonly supported?: boolean; show(payload: DesktopNotificationPayload): Promise<void> };
  journald?: { write(payload: JournalNotificationPayload): Promise<void> };
  env?: Record<string, string | undefined>;
  isDoNotDisturb?: () => boolean;
  logWarn?: (message: string) => void;
}

/** syslog priorities, so `journalctl -p warning` finds what it should. */
const PRIORITY: Readonly<Record<NotificationUrgency, number>> = Object.freeze({ critical: 2, warning: 4, normal: 5, low: 6 });

const DEFAULT_URGENCY = 'normal';

/**
 * Which transport should carry this notification.
 *
 * @param {{ hasDesktop: boolean, env: Record<string, string|undefined> }} options
 *   `hasDesktop` is the caller's answer to "am I a GUI with a working
 *   notification daemon" — in practice `Notification.isSupported()`.
 * @returns {'desktop' | 'journald'}
 */
export function chooseRoute({
  hasDesktop = false,
  env = {},
}: {
  hasDesktop?: boolean;
  env?: Record<string, string | undefined>;
} = {}): NotificationRoute {
  if (!hasDesktop) return 'journald';
  // Display + session bus required; without DBus, desktop notifies fail silently.
  const hasDisplay = Boolean(env.WAYLAND_DISPLAY || env.DISPLAY);
  const hasDbus = Boolean(env.DBUS_SESSION_BUS_ADDRESS);
  return hasDisplay && hasDbus ? 'desktop' : 'journald';
}

/**
 * Escape for org.freedesktop.Notifications / Pango-ish markup.
 * Bodies are unit names / process lines / journal text — never trust as HTML.
 */
export function escapeNotificationBody(text: unknown): string {
  if (typeof text !== 'string') return '';
  return escapeHtml(text);
}

export class NotifyService {
  private readonly desktop: NotifyServiceOptions['desktop'];
  private readonly journald: NotifyServiceOptions['journald'];
  private readonly env: Record<string, string | undefined>;
  private readonly isDoNotDisturb: () => boolean;
  private readonly logWarn: (message: string) => void;

  /**
   * @param {object} options
   * @param {{ supported?: boolean, show: Function }} options.desktop
   * @param {{ write: Function }} options.journald
   * @param {() => boolean} [options.isDoNotDisturb] - owned by the renderer's
   *   NotificationManager; injected so there is one preference, not two.
   */
  constructor({
    desktop,
    journald,
    env = {},
    isDoNotDisturb = () => false,
    logWarn = () => {},
  }: NotifyServiceOptions = {}) {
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
  async notify({
    title,
    body = '',
    actionLabel = null,
    urgency = DEFAULT_URGENCY,
  }: {
    title?: unknown;
    body?: unknown;
    actionLabel?: unknown;
    urgency?: unknown;
  } = {}): Promise<NotifyResult> {
    if (typeof title !== 'string' || title.trim() === '') {
      this.logWarn('Refusing to post a notification with no title');
      return { sent: false };
    }

    const safeBody = typeof body === 'string' ? body : '';
    const safeActionLabel = typeof actionLabel === 'string' ? actionLabel : null;
    const safeUrgency: NotificationUrgency =
      urgency === 'critical' || urgency === 'warning' || urgency === 'low' ? urgency : 'normal';
    const route = chooseRoute({ hasDesktop: this.desktop?.supported === true, env: this.env });
    // DND asks not to be interrupted; it does not ask to lose the record. The
    // journald line goes out either way, and only the toast is suppressed.
    // Critical is the one exception worth having: the machine is about to shut
    // itself down, and "you asked not to be disturbed" is not the right answer.
    const suppressed = route === 'desktop' && safeUrgency !== 'critical' && this.isDoNotDisturb();

    try {
      if (route === 'desktop' && !suppressed) {
        if (!this.desktop) throw new Error('Desktop notification transport is unavailable');
        await this.desktop.show({
          title,
          body: escapeNotificationBody(safeBody),
          actionLabel: safeActionLabel,
          urgency: safeUrgency
        });
        return { sent: true, route: 'desktop' };
      }

      if (!this.journald) throw new Error('Journald notification transport is unavailable');
      await this.journald.write({
        message: safeBody ? `${title}: ${safeBody}` : title,
        priority: PRIORITY[safeUrgency]
      });
      return { sent: true, route: 'journald' };
    } catch (error) {
      this.logWarn(`Notification failed: ${error instanceof Error ? error.message : String(error)}`);
      return { sent: false };
    }
  }
}

export default NotifyService;
