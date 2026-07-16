// Laptop battery charge threshold and vendor power policy broker.

export function parseChargeThreshold_sysfs(text) {
  const start = Number.parseInt(String(text ?? '').split('\n')[0], 10);
  return Number.isFinite(start) ? start : null;
}

export function detectBatteryControlSurface({ ideapad, asus, thinkpad, tlpActive } = {}) {
  const surfaces = [];
  if (ideapad) surfaces.push({ vendor: 'lenovo-ideapad', path: '/sys/class/power_supply/BAT0/charge_control_end_threshold' });
  if (asus) surfaces.push({ vendor: 'asus', path: '/sys/class/power_supply/BAT0/charge_threshold' });
  if (thinkpad) surfaces.push({ vendor: 'thinkpad', path: 'thinkpad_acpi' });
  return {
    available: surfaces.length > 0,
    surfaces,
    managedByTlp: Boolean(tlpActive),
  };
}

export const BATTERY_PROFILES = Object.freeze({
  desk: { threshold: 80, label: 'Desk mode (80% cap)', reason: 'Preserves battery longevity on AC' },
  travel: { threshold: 100, label: 'Travel mode (100%)', reason: 'Maximum runtime away from outlet' },
  balanced: { threshold: 90, label: 'Balanced (90%)', reason: 'Compromise for daily use' },
});

export function recommendBatteryProfile({ onAc, travelIntent } = {}) {
  if (travelIntent) return { ...BATTERY_PROFILES.travel, profileId: 'travel' };
  if (onAc) return { ...BATTERY_PROFILES.desk, profileId: 'desk' };
  return { ...BATTERY_PROFILES.balanced, profileId: 'balanced' };
}

export function buildThresholdChangeRecord({ profileId, threshold, previous, reason }) {
  return {
    timestamp: Date.now(),
    profileId,
    threshold,
    previous,
    reason,
  };
}