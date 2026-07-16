// Pattern-based log analyzer: regex rules + curated knowledge base entries.
// Consumed by diagnosis rules and Codex diagnostics — no I/O here.

export const KERNEL_LOG_PATTERNS = Object.freeze([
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

export function matchLogPatterns(messages = []) {
  const hits = [];
  const seen = new Set();
  for (const raw of messages) {
    const message = typeof raw === 'string' ? raw : raw?.message ?? '';
    if (!message) continue;
    for (const rule of KERNEL_LOG_PATTERNS) {
      if (!rule.pattern.test(message)) continue;
      const key = `${rule.id}:${message.slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({
        ...rule,
        message,
        timestamp: typeof raw === 'object' ? raw.timestamp : null,
      });
    }
  }
  hits.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  return hits;
}

export function rankRemediationSuggestions(hits = []) {
  return [...hits].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
}