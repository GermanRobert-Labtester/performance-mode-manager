// Battery calibration and runtime forecasting.

export function estimateBatteryRuntime({
  chargePct = null,
  drainW = null,
  capacityWh = null,
  onBattery = true,
} = {}) {
  if (!onBattery) {
    return { available: false, reason: 'System is on AC power.' };
  }
  if (!Number.isFinite(chargePct) || !Number.isFinite(drainW) || drainW <= 0) {
    return { available: false, reason: 'Need charge percentage and discharge rate.' };
  }
  const effectiveWh = Number.isFinite(capacityWh)
    ? capacityWh * (chargePct / 100)
    : null;
  const hours = effectiveWh != null ? effectiveWh / drainW : null;
  const minutes = hours != null ? Math.round(hours * 60) : null;
  return {
    available: minutes != null,
    chargePct,
    drainW,
    capacityWh: capacityWh ?? null,
    forecastMinutes: minutes,
    forecastHours: hours != null ? Number(hours.toFixed(2)) : null,
    confidence: capacityWh != null ? 'high' : 'medium',
  };
}

export function comparePowerSavingAction(baseline = {}, after = {}) {
  const base = estimateBatteryRuntime(baseline);
  const next = estimateBatteryRuntime(after);
  if (!base.available || !next.available) {
    return { available: false, reason: 'Insufficient battery telemetry for comparison.' };
  }
  const deltaMin = (next.forecastMinutes ?? 0) - (base.forecastMinutes ?? 0);
  return {
    available: true,
    baseline: base,
    after: next,
    deltaMinutes: deltaMin,
    improved: deltaMin > 5,
    message: deltaMin > 5
      ? `Estimated runtime extended by ~${deltaMin} minutes.`
      : deltaMin < -5
        ? `Estimated runtime shortened by ~${Math.abs(deltaMin)} minutes.`
        : 'Runtime estimate within noise band.',
  };
}