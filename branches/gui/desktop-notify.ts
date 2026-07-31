// The real transports behind NotifyService, wired for the GUI main process.
//
// NotifyService itself lives in shared/ and takes these injected, so the TUI can
// use the same routing without dragging Electron into its import graph. This is
// the Electron-specific half: the bit that knows `Notification` exists and that
// clicking one should raise the window.

import { Notification } from 'electron';
import {
  NotifyService,
  type DesktopNotificationPayload,
  type JournalNotificationPayload,
} from '../shared/monitoring/notify-service.js';
import { execFileAsync } from '../shared/exec.js';
import { warn as logWarn } from './log.js';
import type { BrowserWindow } from 'electron';

/**
 * @param {object} options
 * @param {() => import('electron').BrowserWindow | undefined} options.getWindow
 * @param {(actionId: string | null) => void} [options.onActivate] - what a
 *   click on the notification should do; the "View Details" the spec asks for.
 * @param {() => boolean} [options.isDoNotDisturb]
 */
export function createDesktopNotifier({
  getWindow,
  onActivate = () => {},
  isDoNotDisturb = () => false,
}: {
  getWindow: () => BrowserWindow | undefined;
  onActivate?: (actionId: string | null) => void;
  isDoNotDisturb?: () => boolean;
}): NotifyService {
  const desktop = {
    // Queried per-notification rather than cached at startup: the daemon can
    // come and go with the session, and this is cheap.
    get supported() {
      return Notification.isSupported();
    },
    async show({ title, body, actionLabel, urgency }: DesktopNotificationPayload): Promise<void> {
      const notification = new Notification({
        title,
        body,
        // Freedesktop urgency. Electron only surfaces it on Linux, which is the
        // only platform this app runs on.
        urgency: urgency === 'critical' ? 'critical' : urgency === 'low' ? 'low' : 'normal',
        // Actions are macOS-only in Electron, so the button the spec asks for
        // is the notification body itself: clicking it raises the window on the
        // relevant view. KDE renders the whole toast as clickable.
        actions: []
      });
      notification.on('click', () => {
        const window = getWindow();
        if (window && !window.isDestroyed()) {
          if (window.isMinimized()) window.restore();
          window.show();
          window.focus();
        }
        onActivate(actionLabel);
      });
      notification.show();
    }
  };

  const journald = {
    async write({ message, priority }: JournalNotificationPayload): Promise<void> {
      // systemd-cat rather than `logger`: it tags correctly and needs no syslog
      // daemon. It reads stdin by default, but execFile cannot write stdin —
      // so it runs `echo` and journals its output instead. The message is an
      // argv element, never a shell word, so its content cannot be interpreted.
      // Failure propagates to NotifyService, which warns; there is nowhere left
      // to report to at that point.
      await execFileAsync('systemd-cat', [
        '-t', 'performance-mode-manager',
        '-p', String(priority),
        'echo', message
      ], { timeout: 5000 });
    }
  };

  return new NotifyService({
    desktop,
    journald,
    env: process.env,
    isDoNotDisturb,
    logWarn: (message: string) => logWarn(message)
  });
}

export default createDesktopNotifier;
