// Fan curve analysis, thermal anomaly detection, PWM honor watchdog.

export interface HwmonFanSensor {
  type?: string;
  name?: string;
  label?: string;
  value?: number | null;
  rpm?: number | null;
  pwm?: number | null;
  pwmEnable?: number | null;
}

export interface ThermalAnomalyInput {
  tempC?: number | null;
  fanRpm?: number | null;
  prevTempC?: number | null;
  prevFanRpm?: number | null;
  deltaMs?: number;
}

export function parsePwmChannels(hwmonSensors: readonly HwmonFanSensor[] = []) {
  return hwmonSensors
    .filter(s => s.type === 'fan' || s.name?.startsWith('fan'))
    .map(s => ({
      label: s.label ?? s.name,
      rpm: s.value ?? s.rpm,
      pwm: s.pwm ?? null,
      pwmEnable: s.pwmEnable ?? null,
    }));
}

export function detectThermalAnomaly({
  tempC,
  fanRpm,
  prevTempC,
  prevFanRpm,
  deltaMs = 5000,
}: ThermalAnomalyInput = {}) {
  const tempRise = (tempC ?? 0) - (prevTempC ?? 0);
  const fanDelta = (fanRpm ?? 0) - (prevFanRpm ?? 0);
  const anomalies: Array<{
    type: 'fan-lag' | 'fan-stuck';
    level: 'warning' | 'critical';
    message: string;
    confidence: number;
  }> = [];
  if (tempRise >= 8 && fanDelta <= 50 && deltaMs <= 10_000) {
    anomalies.push({
      type: 'fan-lag',
      level: 'warning',
      message: 'Temperature rose sharply but fan RPM barely changed — EC/firmware may override PWM',
      confidence: 0.75,
    });
  }
  if ((tempC ?? 0) >= 90 && (fanRpm ?? 0) < 1000) {
    anomalies.push({
      type: 'fan-stuck',
      level: 'critical',
      message: 'High temperature with low fan speed — check pwm_enable and vendor daemon conflicts',
      confidence: 0.85,
    });
  }
  return anomalies;
}

export const FAN_PRESETS = Object.freeze({
  quiet: { label: 'Quiet mode', maxRpmPercent: 60, tempTargetC: 75 },
  balanced: { label: 'Balanced', maxRpmPercent: 80, tempTargetC: 82 },
  compile: { label: 'Compile mode', maxRpmPercent: 100, tempTargetC: 88 },
} as const);

export type FanPresetId = keyof typeof FAN_PRESETS;

export function suggestFanPreset(workload: string = 'balanced') {
  return workload in FAN_PRESETS
    ? FAN_PRESETS[workload as FanPresetId]
    : FAN_PRESETS.balanced;
}

export function checkPwmHonored({
  requestedPwm,
  actualRpm,
  expectedRpmCurve,
}: {
  requestedPwm?: number | null;
  actualRpm?: number | null;
  expectedRpmCurve?: (pwm: number) => number;
}) {
  if (typeof requestedPwm !== 'number' || !Number.isFinite(requestedPwm)
    || typeof actualRpm !== 'number' || !Number.isFinite(actualRpm)) {
    return { honored: null };
  }
  const expected = expectedRpmCurve?.(requestedPwm);
  if (typeof expected !== 'number' || !Number.isFinite(expected)) return { honored: null };
  const ratio = actualRpm / expected;
  return {
    honored: ratio >= 0.7,
    ratio,
    note: ratio < 0.7 ? 'PWM change not reflected in RPM — firmware may own fan control' : null,
  };
}

const VENDOR_FAN_DAEMONS = Object.freeze([
  { name: 'nbfc', pattern: /nbfc/i },
  { name: 'thinkfan', pattern: /thinkfan/i },
  { name: 'asus-fan-control', pattern: /asus.*fan/i },
  { name: 'fancontrol', pattern: /fancontrol/i },
  { name: 'tlp', pattern: /tlp/i },
]);

export function detectVendorFanDaemonConflicts(
  processes: ReadonlyArray<{ comm?: string | null; cmdline?: string | null }> = [],
  activeUnits: readonly string[] = [],
) {
  const running = VENDOR_FAN_DAEMONS.filter(d =>
    processes.some(p => d.pattern.test(p.comm ?? p.cmdline ?? ''))
    || activeUnits.some(u => d.pattern.test(u)));
  return {
    daemons: running.map(d => d.name),
    conflict: running.length > 1,
    message: running.length > 1
      ? `${running.map(d => d.name).join(' + ')} may fight over PWM channels`
      : null,
  };
}

export interface ThermalZone {
  id: string | number;
  type: string;
  tempC: number | null;
  tripPoints?: ReadonlyArray<{
    type: string;
    tempC: number;
    writable?: boolean;
  }>;
}

export function parseThermalTripPoints(zones: readonly ThermalZone[] = []) {
  return zones.map(z => ({
    id: z.id,
    type: z.type,
    tempC: z.tempC,
    tripPoints: (z.tripPoints ?? []).map(tp => ({
      type: tp.type,
      tempC: tp.tempC,
      writable: tp.writable ?? false,
      consequence: tp.type === 'critical' ? 'Emergency shutdown' : tp.type === 'passive' ? 'Kernel throttling' : 'Fan boost',
    })),
  }));
}

export function parseCoreThrottleFlags(cores: ReadonlyArray<{
  cpu: number;
  throttleCount?: number;
  throttled?: boolean;
  freqMhz?: number | null;
}> = []) {
  return cores
    .filter(c => (c.throttleCount ?? 0) > 0 || c.throttled)
    .map(c => ({
      cpu: c.cpu,
      throttleCount: c.throttleCount ?? 0,
      freqMhz: c.freqMhz ?? null,
      message: 'Core hit thermal throttle — check paste, fan curve, or power limits',
    }));
}

export function buildFanCurvePoints(preset: string = 'balanced') {
  const curves = {
    quiet: [{ temp: 40, pwm: 80 }, { temp: 60, pwm: 120 }, { temp: 80, pwm: 160 }],
    balanced: [{ temp: 40, pwm: 100 }, { temp: 60, pwm: 150 }, { temp: 80, pwm: 210 }],
    compile: [{ temp: 40, pwm: 120 }, { temp: 60, pwm: 180 }, { temp: 80, pwm: 255 }],
  } as const;
  return preset in curves ? curves[preset as keyof typeof curves] : curves.balanced;
}
