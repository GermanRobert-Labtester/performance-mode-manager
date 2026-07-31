// IIO + hwmon sensor intelligence — ambient light, accelerometer, labelled hwmon.

export const SENSOR_STATUS_THRESHOLDS = Object.freeze({
  warnRatio: 0.75,
  criticalRatio: 0.90,
});

export type SensorLevel = 'unknown' | 'ok' | 'warning' | 'critical';
export type SensorType = 'temp' | 'in' | 'fan' | 'curr' | 'power' | string;

export interface IioChannel {
  readonly name: string;
  readonly type: string;
  readonly raw: number;
  readonly value: number | null;
}

export interface HwmonSensor {
  readonly type: SensorType;
  readonly index: number;
  readonly value: number;
  readonly label?: string | null;
  readonly alias?: string;
  readonly warn?: number | null;
  readonly critical?: number | null;
  readonly displayName?: string;
  readonly status?: SensorLevel;
}

export interface HwmonChip {
  readonly chip: string;
  readonly sensors: readonly HwmonSensor[];
  readonly source?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseIioScale(raw: unknown): number {
  const n = Number.parseFloat(String(raw ?? '').trim());
  return Number.isFinite(n) ? n : 1;
}

export function parseIioOffset(raw: unknown): number {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

export function computeIioValue(raw: unknown, scale = 1, offset = 0): number | null {
  const r = Number.parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isFinite(r)) return null;
  return (r + offset) * scale;
}

const IIO_CHANNEL_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/illuminance/, 'illuminance'],
  [/accel/, 'accelerometer'],
  [/anglvel|gyro/, 'gyroscope'],
  [/temp/, 'temperature'],
  [/humidity/, 'humidity'],
];

export function classifyIioChannel(name = ''): string {
  const n = String(name).toLowerCase();
  for (const [pattern, type] of IIO_CHANNEL_RULES) {
    if (pattern.test(n)) return type;
  }
  return 'other';
}

export function buildIioDevice({ name, channels = [], samplingFrequencyHz = null }: {
  readonly name: string;
  readonly channels?: readonly IioChannel[];
  readonly samplingFrequencyHz?: number | null;
}) {
  const illuminance = channels.find(c => c.type === 'illuminance');
  return {
    name,
    channels,
    samplingFrequencyHz,
    illuminanceLux: illuminance?.value ?? null,
    hasAmbientLight: Boolean(illuminance),
  };
}

export function parseHwmonLabel(raw: unknown): string | null {
  const text = String(raw ?? '').trim();
  return text || null;
}

export function defaultHwmonLabel(sensorType: SensorType, index: number): string {
  const map: Readonly<Record<string, string>> = {
    temp: 'Temperature',
    in: 'Voltage',
    fan: 'Fan',
    curr: 'Current',
    power: 'Power',
  };
  const base = map[sensorType] ?? sensorType;
  return `${base} ${index}`;
}

export function classifySensorLevel(
  { value, critical }: Pick<HwmonSensor, 'value' | 'critical'>,
): SensorLevel {
  if (!Number.isFinite(value) || typeof critical !== 'number' || !Number.isFinite(critical) || critical <= 0) {
    return 'unknown';
  }
  const ratio = value / critical;
  if (ratio >= SENSOR_STATUS_THRESHOLDS.criticalRatio) return 'critical';
  if (ratio >= SENSOR_STATUS_THRESHOLDS.warnRatio) return 'warning';
  return 'ok';
}

export function groupHwmonSensors(chips: readonly HwmonChip[] = []) {
  return chips.map(chip => ({
    ...chip,
    sensors: (chip.sensors ?? []).map(sensor => ({
      ...sensor,
      status: classifySensorLevel(sensor),
      displayName: sensor.alias ?? sensor.label ?? defaultHwmonLabel(sensor.type, sensor.index),
    })),
  }));
}

function classifyLibsensorMetric(metric: string): SensorType {
  if (/fan/i.test(metric)) return 'fan';
  if (/in\d+/.test(metric)) return 'in';
  return 'temp';
}

function parseLibsensorReading(
  metric: string,
  value: number,
  groupName: string,
  index: number,
): HwmonSensor {
  const type = classifyLibsensorMetric(metric);
  const scaled = type === 'temp' ? value * 1000 : value;
  const hotTemp = type === 'temp' && value > 85;
  return {
    type,
    index,
    value: scaled,
    label: groupName,
    displayName: `${groupName} ${metric}`,
    status: hotTemp ? 'warning' : 'ok',
  };
}

function parseLibsensorGroup(groupName: string, readings: unknown, startIndex: number): HwmonSensor[] {
  if (!isRecord(readings)) return [];
  const sensors: HwmonSensor[] = [];
  for (const [metric, value] of Object.entries(readings)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    sensors.push(parseLibsensorReading(metric, value, groupName, startIndex + sensors.length + 1));
  }
  return sensors;
}

function parseLibsensorChip(chipName: string, groups: unknown): HwmonChip | null {
  if (!isRecord(groups)) return null;
  const sensors: HwmonSensor[] = [];
  for (const [groupName, readings] of Object.entries(groups)) {
    sensors.push(...parseLibsensorGroup(groupName, readings, sensors.length));
  }
  if (!sensors.length) return null;
  return { chip: chipName, sensors, source: 'libsensors' };
}

/** Parse `sensors -u -j` JSON into chip rows with status levels. */
export function parseSensorsJson(text: unknown): HwmonChip[] {
  let data: unknown;
  try {
    data = JSON.parse(String(text ?? ''));
  } catch {
    return [];
  }
  if (!isRecord(data)) return [];
  const chips: HwmonChip[] = [];
  for (const [chipName, groups] of Object.entries(data)) {
    const chip = parseLibsensorChip(chipName, groups);
    if (chip) chips.push(chip);
  }
  return chips;
}

export function parseSensorAliasesToml(text: unknown): Record<string, Record<string, string>> {
  const aliases: Record<string, Record<string, string>> = {};
  let currentChip: string | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const section = /^\[([^\]]+)\]$/.exec(trimmed);
    if (section) {
      currentChip = section[1];
      aliases[currentChip] = aliases[currentChip] ?? {};
      continue;
    }
    const kv = /^([\w.-]+)\s*=\s*"([^"]*)"$/.exec(trimmed);
    if (kv && currentChip) aliases[currentChip][kv[1]] = kv[2];
  }
  return aliases;
}
