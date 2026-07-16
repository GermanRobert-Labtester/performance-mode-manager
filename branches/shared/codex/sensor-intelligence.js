// IIO + hwmon sensor intelligence — ambient light, accelerometer, labelled hwmon.

export const SENSOR_STATUS_THRESHOLDS = Object.freeze({
  warnRatio: 0.75,
  criticalRatio: 0.90,
});

export function parseIioScale(raw) {
  const n = Number.parseFloat(String(raw ?? '').trim());
  return Number.isFinite(n) ? n : 1;
}

export function parseIioOffset(raw) {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

export function computeIioValue(raw, scale = 1, offset = 0) {
  const r = Number.parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isFinite(r)) return null;
  return (r + offset) * scale;
}

export function classifyIioChannel(name = '') {
  const n = String(name).toLowerCase();
  if (n.includes('illuminance')) return 'illuminance';
  if (n.includes('accel')) return 'accelerometer';
  if (n.includes('anglvel') || n.includes('gyro')) return 'gyroscope';
  if (n.includes('temp')) return 'temperature';
  if (n.includes('humidity')) return 'humidity';
  return 'other';
}

export function buildIioDevice({ name, channels = [], samplingFrequencyHz = null }) {
  const illuminance = channels.find(c => c.type === 'illuminance');
  return {
    name,
    channels,
    samplingFrequencyHz,
    illuminanceLux: illuminance?.value ?? null,
    hasAmbientLight: Boolean(illuminance),
  };
}

export function parseHwmonLabel(raw) {
  const text = String(raw ?? '').trim();
  return text || null;
}

export function defaultHwmonLabel(sensorType, index) {
  const map = {
    temp: 'Temperature',
    in: 'Voltage',
    fan: 'Fan',
    curr: 'Current',
    power: 'Power',
  };
  const base = map[sensorType] ?? sensorType;
  return `${base} ${index}`;
}

export function classifySensorLevel({ value, warn: _warn, critical }) {
  if (!Number.isFinite(value) || !Number.isFinite(critical) || critical <= 0) {
    return 'unknown';
  }
  const ratio = value / critical;
  if (ratio >= SENSOR_STATUS_THRESHOLDS.criticalRatio) return 'critical';
  if (ratio >= SENSOR_STATUS_THRESHOLDS.warnRatio) return 'warning';
  return 'ok';
}

export function groupHwmonSensors(chips = []) {
  return chips.map(chip => ({
    ...chip,
    sensors: (chip.sensors ?? []).map(sensor => ({
      ...sensor,
      status: classifySensorLevel(sensor),
      displayName: sensor.alias ?? sensor.label ?? defaultHwmonLabel(sensor.type, sensor.index),
    })),
  }));
}

/** Parse `sensors -u -j` JSON into chip rows with status levels. */
export function parseSensorsJson(text) {
  let data;
  try {
    data = JSON.parse(String(text ?? ''));
  } catch {
    return [];
  }
  const chips = [];
  for (const [chipName, groups] of Object.entries(data)) {
    if (!groups || typeof groups !== 'object') continue;
    const sensors = [];
    for (const [groupName, readings] of Object.entries(groups)) {
      if (!readings || typeof readings !== 'object') continue;
      for (const [metric, value] of Object.entries(readings)) {
        if (!Number.isFinite(value)) continue;
        const type = /fan/i.test(metric) ? 'fan' : /in\d+/.test(metric) ? 'in' : 'temp';
        const scaled = type === 'temp' ? value * 1000 : value;
        sensors.push({
          type,
          index: sensors.length + 1,
          value: scaled,
          label: groupName,
          displayName: `${groupName} ${metric}`,
          status: type === 'temp' && value > 85 ? 'warning' : 'ok',
        });
      }
    }
    if (sensors.length) chips.push({ chip: chipName, sensors, source: 'libsensors' });
  }
  return chips;
}

export function parseSensorAliasesToml(text) {
  const aliases = {};
  let currentChip = null;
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