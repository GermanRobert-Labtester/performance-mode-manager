// System tray health aggregation (pure) + Electron tray wiring.

import type {
  App,
  MenuItemConstructorOptions,
  NativeImage,
  Tray,
} from 'electron';
import { warn as logWarn } from './log.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';

export type TrayHealthLevel = 'neutral' | 'healthy' | 'warning' | 'critical';

interface TrayAlert {
  readonly level?: unknown;
  readonly severity?: unknown;
  readonly message?: unknown;
  readonly title?: unknown;
  readonly text?: unknown;
}

export interface TrayHealth {
  readonly level: TrayHealthLevel;
  readonly color: string;
  readonly topAlerts: readonly string[];
}

interface TrayManagerDependencies {
  readonly Tray: typeof import('electron').Tray;
  readonly Menu: typeof import('electron').Menu;
  readonly nativeImage: typeof import('electron').nativeImage;
  readonly app: App;
  readonly iconPath: string;
  readonly getHealth?: () => Promise<unknown>;
  readonly onShow?: () => void;
  readonly onQuit?: () => void;
  readonly profiles?: readonly { readonly key: string; readonly name: string }[];
  readonly onApplyProfile?: (key: string) => void;
}

export interface TrayManager {
  readonly tray: Tray | null;
  readonly refresh: () => Promise<void>;
  readonly destroy?: () => void;
}

function alertList(value: unknown): TrayAlert[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TrayAlert => typeof item === 'object' && item !== null);
}

function normalizeAlertLevel(item: TrayAlert): TrayHealthLevel {
  const raw = String(item?.level ?? item?.severity ?? 'info').toLowerCase();
  const critical = raw === 'critical' || raw === 'error' || raw === 'danger';
  if (critical) return 'critical';
  const warning = raw === 'warning' || raw === 'warn';
  if (warning) return 'warning';
  const healthy = raw === 'healthy' || raw === 'ok' || raw === 'success';
  return healthy ? 'healthy' : 'neutral';
}

function alertMessage(item: TrayAlert): string | null {
  const value = item.message ?? item.title ?? item.text;
  return typeof value === 'string' && value ? value : null;
}

function overallTrayLevel(normalized: readonly TrayHealthLevel[]): TrayHealthLevel {
  if (normalized.some(v => v === 'critical')) return 'critical';
  if (normalized.some(v => v === 'warning')) return 'warning';
  if (normalized.length > 0 && normalized.every(v => v === 'healthy')) return 'healthy';
  return 'neutral';
}

const TRAY_COLORS: Readonly<Record<TrayHealthLevel, string>> = {
  neutral: '#808080',
  healthy: '#2ecc71',
  warning: '#f1c40f',
  critical: '#e74c3c',
};

export function aggregateTrayHealth(alerts: unknown = []): TrayHealth {
  const list = alertList(alerts);
  const normalized = list.map(normalizeAlertLevel);
  const level = overallTrayLevel(normalized);
  const topAlerts = list.flatMap(item => {
    const msg = alertMessage(item);
    return msg ? [msg] : [];
  }).slice(0, 3);
  return { level, color: TRAY_COLORS[level], topAlerts };
}

export function applyTrayHealth(
  tray: Tray | null,
  health: TrayHealth,
  icons: Readonly<Record<TrayHealthLevel, NativeImage>>,
): void {
  if (!tray) return;
  const image = icons[health.level] ?? icons.neutral;
  if (image) tray.setImage(image);
  const title = health.topAlerts.length
    ? health.topAlerts.join('\n')
    : `Performance Mode Manager — ${health.level}`;
  tray.setToolTip(title);
}

function buildTrayMenuItems(
  health: TrayHealth,
  deps: Pick<TrayManagerDependencies, 'app' | 'onShow' | 'onQuit' | 'profiles' | 'onApplyProfile'>,
): MenuItemConstructorOptions[] {
  const { app, onShow, onQuit, profiles = [], onApplyProfile } = deps;
  const items: MenuItemConstructorOptions[] = [];
  if (health.topAlerts.length) {
    for (const alert of health.topAlerts) {
      items.push({ label: String(alert).slice(0, 96), enabled: false });
    }
    items.push({ type: 'separator' });
  } else if (health.level !== 'healthy') {
    items.push({
      label: health.level === 'neutral' ? 'Health status unknown' : `Status: ${health.level}`,
      enabled: false,
    });
    items.push({ type: 'separator' });
  }
  items.push({ label: 'Show', click: () => onShow?.() });
  for (const p of profiles.slice(0, 4)) {
    items.push({ label: `Profile: ${p.name}`, click: () => onApplyProfile?.(p.key) });
  }
  items.push({ type: 'separator' });
  items.push({ label: 'Quit', click: () => (onQuit ? onQuit() : app.quit()) });
  return items;
}

export function createTrayManager(deps: TrayManagerDependencies): TrayManager {
  const { Tray, Menu, nativeImage, iconPath, getHealth } = deps;
  if (!Tray || !nativeImage || !iconPath) return { tray: null, refresh: async () => {} };

  const baseIcon = nativeImage.createFromPath(iconPath);
  const icons: Readonly<Record<TrayHealthLevel, NativeImage>> = {
    neutral: baseIcon,
    healthy: baseIcon,
    warning: baseIcon,
    critical: baseIcon,
  };
  const tray = new Tray(icons.neutral);
  tray.setToolTip('Performance Mode Manager');

  let cachedAlerts: TrayAlert[] = [];

  const buildMenu = (alerts: unknown = cachedAlerts) =>
    Menu.buildFromTemplate(buildTrayMenuItems(aggregateTrayHealth(alerts), deps));

  const applyAlerts = (alerts: TrayAlert[]): void => {
    cachedAlerts = alerts;
    applyTrayHealth(tray, aggregateTrayHealth(alerts), icons);
    tray.setContextMenu(buildMenu(alerts));
  };

  const refresh = async (): Promise<void> => {
    try {
      applyAlerts(alertList(await getHealth?.()));
    } catch (error: unknown) {
      logWarn('Tray health refresh failed:', sanitizeErrorMessage(error));
      applyAlerts([]);
    }
  };

  tray.setContextMenu(buildMenu());
  tray.on('click', () => {
    tray.popUpContextMenu(buildMenu(cachedAlerts));
  });
  const logRefreshFail = (label: string) => (error: unknown) => {
    logWarn(label, sanitizeErrorMessage(error));
  };
  refresh().catch(logRefreshFail('Tray initial refresh failed:'));
  const timer = setInterval(() => {
    refresh().catch(logRefreshFail('Tray poll refresh failed:'));
  }, 30_000);

  return {
    tray,
    refresh,
    destroy: () => {
      clearInterval(timer);
      tray.destroy();
    },
  };
}
