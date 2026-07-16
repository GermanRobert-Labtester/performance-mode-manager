// Battery wear, TLP audit, governor profiles, backlight, power events.

export function estimateBatteryWear({ fullChargeMah = 0, designMah = 0 } = {}) {
  if (!designMah || !fullChargeMah) return { wearPercent: null, level: 'unknown' };
  const wearPercent = Math.round((1 - fullChargeMah / designMah) * 100);
  return {
    wearPercent: Math.max(0, wearPercent),
    fullChargeMah,
    designMah,
    level: wearPercent > 30 ? 'warning' : wearPercent > 50 ? 'critical' : 'ok',
    cyclesEstimate: wearPercent > 0 ? Math.round(wearPercent / 0.5) : null,
  };
}

export function auditTlpConfig(text) {
  const raw = String(text ?? '');
  const issues = [];
  if (/CPU_SCALING_GOVERNOR_ON_AC=performance/.test(raw) && /CPU_SCALING_GOVERNOR_ON_BAT=performance/.test(raw)) {
    issues.push('Performance governor on battery — reduces runtime.');
  }
  if (!/USB_AUTOSUSPEND=/.test(raw)) issues.push('USB_AUTOSUSPEND not set — may conflict with Codex USB policies.');
  if (/DEVICES_TO_DISABLE_ON_BAT=/.test(raw) && !/wifi|bluetooth/i.test(raw)) {
    issues.push('Radio disable list present — verify Wi-Fi/BT not unintentionally disabled.');
  }
  return { issues, compliant: issues.length === 0, level: issues.length > 2 ? 'warning' : 'ok' };
}

export const GOVERNOR_PROFILES = Object.freeze({
  battery: { governors: ['powersave', 'schedutil'], label: 'Battery saver' },
  balanced: { governors: ['schedutil', 'ondemand'], label: 'Balanced' },
  performance: { governors: ['performance'], label: 'Performance' },
});

export function suggestGovernorProfile(profileId = 'balanced') {
  return GOVERNOR_PROFILES[profileId] ?? GOVERNOR_PROFILES.balanced;
}

export function parseBacklightLevels(text) {
  const current = Number.parseInt(/current.*?(\d+)/i.exec(String(text ?? ''))?.[1] ?? '', 10);
  const max = Number.parseInt(/max.*?(\d+)/i.exec(String(text ?? ''))?.[1] ?? '', 10);
  return {
    current: Number.isFinite(current) ? current : null,
    max: Number.isFinite(max) ? max : null,
    percent: Number.isFinite(current) && Number.isFinite(max) && max > 0
      ? Math.round((current / max) * 100)
      : null,
  };
}

export function parsePowerSourceEvents(lines = []) {
  return lines
    .filter(l => /power_supply|AC.*online|battery/i.test(l))
    .map(l => ({ raw: l.slice(0, 160), type: /online.*1/.test(l) ? 'ac-on' : /online.*0/.test(l) ? 'ac-off' : 'event' }))
    .slice(-10);
}