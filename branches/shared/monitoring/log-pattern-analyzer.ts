// Pattern-based log analyzer: regex rules + curated knowledge base entries.
// Consumed by diagnosis rules and Codex diagnostics — no I/O here.

export interface KernelLogPattern {
  id: string;
  pattern: RegExp;
  severity: 'error' | 'warning';
  category: string;
  title: string;
  rootCause: string;
  recommendedFix: string;
  fixType?: 'applyKernelParam';
  fixParams?: { paramKey: string; value: string };
  confidence: number;
  sideEffects: string[];
}

export interface KernelLogHit extends KernelLogPattern {
  message: string;
  timestamp: string | number | null;
}

export const KERNEL_LOG_PATTERNS: readonly KernelLogPattern[] = Object.freeze([
  {
    id: 'i2c-designware-timeout',
    pattern: /i2c_designware.*timeout|Timeout waiting for bus ready/i,
    severity: 'error',
    category: 'i2c',
    title: 'I2C designware controller timeout',
    rootCause: 'AMD/Intel designware I2C runtime PM can wedge the bus on Lenovo IdeaPad and similar laptops, cascading into touchpad, sensor, and GPU power-management failures.',
    recommendedFix: 'Add i2c_designware.disable_runtime_pm=Y to kernel command line via grubby.',
    fixType: 'applyKernelParam',
    fixParams: { paramKey: 'i2c_designware.disable_runtime_pm', value: 'Y' },
    confidence: 0.87,
    sideEffects: ['Touchpad may lose runtime power management', 'Slightly higher idle power on I2C peripherals'],
  },
  {
    id: 'amdgpu-dmcub-fault',
    pattern: /amdgpu.*(dmcub|dmub).*not responding|DMCUB error/i,
    severity: 'error',
    category: 'gpu',
    title: 'AMDGPU DMCUB firmware fault',
    rootCause: 'Display Microcontroller Unit Block (DMCUB) failed to respond — often correlated with I2C bus stalls or amdgpu power-state transitions.',
    recommendedFix: 'Update linux-firmware and kernel; try amdgpu.dcdebugmask=0x10 or disable runtime PM on I2C.',
    fixType: 'applyKernelParam',
    fixParams: { paramKey: 'amdgpu.dcdebugmask', value: '0x10' },
    confidence: 0.72,
    sideEffects: ['May alter display power management behaviour'],
  },
  {
    id: 'rtl8822ce-crash',
    pattern: /rtl8822|rtw88.*firmware|Firmware crash/i,
    severity: 'warning',
    category: 'network',
    title: 'Realtek RTL8822CE firmware crash',
    rootCause: 'Realtek Wi-Fi firmware reset — common on IdeaPad Slim 3 with RTL8822CE.',
    recommendedFix: 'Update linux-firmware; disable Wi-Fi power save if recurring.',
    confidence: 0.78,
    sideEffects: ['Higher Wi-Fi power draw when power save disabled'],
  },
  {
    id: 'pipewire-underrun',
    pattern: /pipewire.*underrun|xrun|buffer.*underrun/i,
    severity: 'warning',
    category: 'audio',
    title: 'PipeWire buffer underrun',
    rootCause: 'Audio pipeline could not keep up — often during CPU/GPU spikes or I2C-induced system stalls.',
    recommendedFix: 'Increase PipeWire quantum; check for system-wide latency sources.',
    confidence: 0.65,
    sideEffects: ['Slightly higher audio latency if quantum increased'],
  },
  {
    id: 'kwin-lag-warning',
    pattern: /event processing lagging behind|dropped frame|compositor.*lag/i,
    severity: 'warning',
    category: 'compositor',
    title: 'KWin compositor lag detected',
    rootCause: 'Compositor event loop fell behind — often a symptom of kernel/driver stalls (I2C, GPU) rather than KWin itself.',
    recommendedFix: 'Correlate with kernel log timeline; check for i2c_designware or amdgpu errors in the same window.',
    confidence: 0.80,
    sideEffects: [],
  },
  {
    id: 'bluetooth-hci-fail',
    pattern: /Bluetooth: hci\d:.*failed|urb.*failed/i,
    severity: 'warning',
    category: 'bluetooth',
    title: 'Bluetooth HCI transport failure',
    rootCause: 'USB/UART transport to Bluetooth controller failed — may share I2C/USB bus with other peripherals.',
    recommendedFix: 'Reset Bluetooth adapter; check for shared bus timeouts in dmesg.',
    confidence: 0.70,
    sideEffects: ['Brief Bluetooth disconnect during reset'],
  },
]);

function eventFields(value: unknown): { message: string; timestamp: string | number | null } | null {
  if (typeof value === 'string') return { message: value, timestamp: null };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.message !== 'string' || !record.message) return null;
  const timestamp = typeof record.timestamp === 'string' || typeof record.timestamp === 'number'
    ? record.timestamp
    : null;
  return { message: record.message, timestamp };
}

export function matchLogPatterns(messages: readonly unknown[] = []): KernelLogHit[] {
  const hits: KernelLogHit[] = [];
  const seen = new Set<string>();
  for (const raw of messages) {
    const event = eventFields(raw);
    if (!event) continue;
    const { message, timestamp } = event;
    for (const rule of KERNEL_LOG_PATTERNS) {
      if (!rule.pattern.test(message)) continue;
      const key = `${rule.id}:${message.slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({
        ...rule,
        message,
        timestamp,
      });
    }
  }
  hits.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  return hits;
}

export function rankRemediationSuggestions(hits: readonly KernelLogHit[] = []): KernelLogHit[] {
  return [...hits].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
}
