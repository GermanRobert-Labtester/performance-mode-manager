// Pure I2C bus health analysis from dmesg/journal messages and sysfs hints.

const I2C_TIMEOUT_PATTERN = /i2c.*timeout|Timeout waiting for bus ready|i2c_designware/i;
const I2C_CONTROLLER_PATTERN = /i2c-(\d+)|AMDI\d+:\d+|designware/i;

export function parseI2cTimeoutLine(line) {
  const text = String(line ?? '').trim();
  if (!I2C_TIMEOUT_PATTERN.test(text)) return null;
  const controller = (I2C_CONTROLLER_PATTERN.exec(text) ?? [])[0] ?? 'unknown';
  const tsMatch = /^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/.exec(text)
    ?? /\[([^\]]+)\]/.exec(text);
  return {
    message: text,
    controller,
    timestampHint: tsMatch?.[1] ?? null,
    severity: /timeout|not responding/i.test(text) ? 'error' : 'warning',
  };
}

export function analyzeI2cHealth({ events = [], timeoutThreshold = 3, windowMinutes = 30 } = {}) {
  const timeouts = events
    .map(ev => parseI2cTimeoutLine(ev?.message ?? ev))
    .filter(Boolean);

  const controllers = new Map();
  for (const t of timeouts) {
    const key = t.controller;
    controllers.set(key, (controllers.get(key) ?? 0) + 1);
  }

  const total = timeouts.length;
  const cascadeRisk = total >= timeoutThreshold;
  const topController = [...controllers.entries()].sort((a, b) => b[1] - a[1])[0];

  return {
    totalTimeouts: total,
    windowMinutes,
    controllers: Object.fromEntries(controllers),
    cascadeRisk,
    topController: topController ? { name: topController[0], count: topController[1] } : null,
    recommendation: cascadeRisk
      ? 'Frequent I2C timeouts detected — add i2c_designware.disable_runtime_pm=Y to kernel cmdline.'
      : total > 0
        ? 'Isolated I2C timeouts — monitor for cascade into touchpad/GPU issues.'
        : 'No recent I2c_designware timeouts in sampled logs.',
    confidence: cascadeRisk ? 0.87 : total > 0 ? 0.55 : 0.2,
    sideEffects: cascadeRisk
      ? ['Touchpad may lose runtime power management']
      : [],
  };
}

export function parseI2cAdapters(text) {
  const adapters = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^i2c-(\d+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (!m) continue;
    adapters.push({ bus: Number.parseInt(m[1], 10), name: m[2], type: m[3], device: m[4] });
  }
  return adapters;
}