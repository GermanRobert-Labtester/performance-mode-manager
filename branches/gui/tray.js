// System tray health aggregation (pure) + Electron tray wiring.

/**
 * @typedef {'neutral' | 'healthy' | 'warning' | 'critical'} TrayHealthLevel
 */

/**
 * @param {Array<{ level?: string, severity?: string }>} alerts
 * @returns {{ level: TrayHealthLevel, color: string, topAlerts: string[] }}
 */
export function aggregateTrayHealth(alerts = []) {
  const list = Array.isArray(alerts) ? alerts : [];
  const normalized = list.map(item => {
    const raw = String(item?.level ?? item?.severity ?? 'info').toLowerCase();
    if (raw === 'critical' || raw === 'error' || raw === 'danger') return 'critical';
    if (raw === 'warning' || raw === 'warn') return 'warning';
    if (raw === 'healthy' || raw === 'ok' || raw === 'success') return 'healthy';
    return 'neutral';
  });
  let level = 'neutral';
  if (normalized.some(v => v === 'critical')) level = 'critical';
  else if (normalized.some(v => v === 'warning')) level = 'warning';
  else if (normalized.length > 0 && normalized.every(v => v === 'healthy')) level = 'healthy';

  const color = {
    neutral: '#808080',
    healthy: '#2ecc71',
    warning: '#f1c40f',
    critical: '#e74c3c',
  }[level];

  const topAlerts = list
    .map(item => item?.message ?? item?.title ?? item?.text ?? null)
    .filter(Boolean)
    .slice(0, 3);

  return { level, color, topAlerts };
}

/**
 * @param {import('electron').Tray | null} tray
 * @param {{ level: TrayHealthLevel, color: string, topAlerts: string[] }} health
 * @param {import('electron').NativeImage} icons
 */
export function applyTrayHealth(tray, health, icons) {
  if (!tray || !health) return;
  const image = icons?.[health.level] ?? icons?.neutral;
  if (image) tray.setImage(image);
  const title = health.topAlerts.length
    ? health.topAlerts.join('\n')
    : `Performance Mode Manager — ${health.level}`;
  tray.setToolTip(title);
}

/**
 * @param {{
 *   Tray: typeof import('electron').Tray,
 *   Menu: typeof import('electron').Menu,
 *   nativeImage: typeof import('electron').nativeImage,
 *   app: import('electron').App,
 *   iconPath: string,
 *   getHealth?: () => Promise<Array<{ level?: string, message?: string }>>,
 *   onShow?: () => void,
 *   onQuit?: () => void,
 *   profiles?: Array<{ key: string, name: string }>,
 *   onApplyProfile?: (key: string) => void,
 * }} deps
 */
export function createTrayManager(deps) {
  const {
    Tray, Menu, nativeImage, app, iconPath, getHealth, onShow, onQuit, profiles = [], onApplyProfile,
  } = deps;
  if (!Tray || !nativeImage || !iconPath) return { tray: null, refresh: async () => {} };

  const baseIcon = nativeImage.createFromPath(iconPath);
  const icons = {
    neutral: baseIcon,
    healthy: baseIcon,
    warning: baseIcon,
    critical: baseIcon,
  };
  const tray = new Tray(icons.neutral);
  tray.setToolTip('Performance Mode Manager');

  let cachedAlerts = [];

  const buildMenu = (alerts = cachedAlerts) => {
    const health = aggregateTrayHealth(alerts);
    const items = [];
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
      items.push({
        label: `Profile: ${p.name}`,
        click: () => onApplyProfile?.(p.key),
      });
    }
    items.push({ type: 'separator' });
    items.push({ label: 'Quit', click: () => (onQuit ? onQuit() : app.quit()) });
    return Menu.buildFromTemplate(items);
  };

  const refresh = async () => {
    try {
      cachedAlerts = await getHealth?.() ?? [];
      applyTrayHealth(tray, aggregateTrayHealth(cachedAlerts), icons);
      tray.setContextMenu(buildMenu(cachedAlerts));
    } catch {
      cachedAlerts = [];
      applyTrayHealth(tray, aggregateTrayHealth([]), icons);
      tray.setContextMenu(buildMenu([]));
    }
  };

  tray.setContextMenu(buildMenu());
  tray.on('click', () => {
    tray.popUpContextMenu(buildMenu(cachedAlerts));
  });
  refresh().catch(() => {});
  const timer = setInterval(() => refresh().catch(() => {}), 30_000);

  return {
    tray,
    refresh,
    destroy: () => {
      clearInterval(timer);
      tray.destroy();
    },
  };
}