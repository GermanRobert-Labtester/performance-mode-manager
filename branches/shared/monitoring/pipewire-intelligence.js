// PipeWire low-latency analysis, xrun detection, and recording-session hints.

export function parsePwDumpNodes(json) {
  let data;
  try {
    data = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return [];
  }
  const nodes = [];
  const list = Array.isArray(data) ? data : data?.info ?? [];
  for (const item of list) {
    const props = item?.props ?? item?.info?.props ?? {};
    if (props['media.class'] && !/Audio\//.test(props['media.class'])) continue;
    nodes.push({
      id: item.id ?? props['object.id'],
      name: props['node.name'] ?? props['application.name'] ?? 'unknown',
      mediaClass: props['media.class'],
      latency: props['node.latency'] ?? null,
      rate: props['audio.rate'] ?? null,
      quantum: props['clock.quantum'] ?? null,
    });
  }
  return nodes;
}

export function parsePipewireConfig(text) {
  const quantum = Number.parseInt(/default\.clock\.quantum\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  const rate = Number.parseInt(/default\.clock\.rate\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  const minQuantum = Number.parseInt(/default\.clock\.min-quantum\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  return { quantum: quantum || null, rate: rate || 48000, minQuantum: minQuantum || null };
}

export function countPipewireXruns(journalLines = []) {
  let xruns = 0;
  let underruns = 0;
  for (const line of journalLines) {
    if (/pipewire.*xrun/i.test(line)) xruns += 1;
    if (/underrun|dropout/i.test(line) && /pipewire|pulse/i.test(line)) underruns += 1;
  }
  return { xruns, underruns, total: xruns + underruns };
}

export function recommendPipewireLatencyProfile({ xruns = 0, governor = 'unknown' } = {}) {
  const profile = {
    id: xruns > 5 ? 'stable' : 'low-latency',
    quantum: xruns > 5 ? 512 : 256,
    rate: 48000,
    minQuantum: xruns > 5 ? 128 : 64,
    confidence: 0.75,
    systemHints: [],
  };
  if (governor !== 'performance') {
    profile.systemHints.push('Set CPU governor to performance during recording');
  }
  profile.systemHints.push('Pin USB audio IRQ if using external interface');
  profile.systemHints.push('Disable USB autosuspend for audio devices');
  return profile;
}

export function buildRecordingSessionStack() {
  return {
    governor: 'performance',
    pipewireQuantum: 256,
    rtPriority: true,
    usbAutosuspend: 'off',
    irqPinning: 'usb-audio',
    confidence: 0.8,
    sideEffects: ['Higher power draw', 'USB devices stay powered'],
  };
}