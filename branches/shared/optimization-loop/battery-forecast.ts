// Battery calibration and runtime forecasting.

export interface BatteryTelemetry {
  readonly chargePct?: number | null;
  readonly drainW?: number | null;
  readonly capacityWh?: number | null;
  readonly onBattery?: boolean;
}

export interface BatteryRuntimeForecast {
  readonly available: boolean;
  readonly reason?: string;
  readonly chargePct?: number;
  readonly drainW?: number;
  readonly capacityWh?: number | null;
  readonly forecastMinutes?: number | null;
  readonly forecastHours?: number | null;
  readonly confidence?: 'high' | 'medium';
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function estimateBatteryRuntime({
  chargePct = null,
  drainW = null,
  capacityWh = null,
  onBattery = true,
}: BatteryTelemetry = {}): BatteryRuntimeForecast {
  if (!onBattery) {
    return { available: false, reason: 'System is on AC power.' };
  }
  if (!finite(chargePct) || !finite(drainW) || drainW <= 0) {
    return { available: false, reason: 'Need charge percentage and discharge rate.' };
  }
  const effectiveWh = finite(capacityWh)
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

export type BatteryActionComparison =
  | { readonly available: false; readonly reason: string }
  | {
    readonly available: true;
    readonly baseline: BatteryRuntimeForecast;
    readonly after: BatteryRuntimeForecast;
    readonly deltaMinutes: number;
    readonly improved: boolean;
    readonly message: string;
  };

export function comparePowerSavingAction(
  baseline: BatteryTelemetry = {},
  after: BatteryTelemetry = {},
): BatteryActionComparison {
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
