// PipeWire low-latency analysis, xrun detection, and recording-session hints.

type UnknownRecord = Record<string, unknown>;

export interface PipewireNode {
  id: string | number | null;
  name: string;
  mediaClass: string | null;
  latency: string | number | null;
  rate: string | number | null;
  quantum: string | number | null;
}

function asRecord(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function scalar(value: unknown): string | number | null {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

function nodeListFromDump(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const root = asRecord(data);
  return Array.isArray(root?.info) ? root.info : [];
}

function nodeNameFromProps(props: UnknownRecord): string {
  if (typeof props['node.name'] === 'string') return props['node.name'];
  if (typeof props['application.name'] === 'string') return props['application.name'];
  return 'unknown';
}

function toPipewireNode(item: unknown): PipewireNode | null {
  const itemRecord = asRecord(item);
  if (!itemRecord) return null;
  const info = asRecord(itemRecord.info);
  const props = asRecord(itemRecord.props) ?? asRecord(info?.props) ?? {};
  const mediaClass = typeof props['media.class'] === 'string' ? props['media.class'] : null;
  if (mediaClass && !/Audio\//.test(mediaClass)) return null;
  return {
    id: scalar(itemRecord.id) ?? scalar(props['object.id']),
    name: nodeNameFromProps(props),
    mediaClass,
    latency: scalar(props['node.latency']),
    rate: scalar(props['audio.rate']),
    quantum: scalar(props['clock.quantum']),
  };
}

export function parsePwDumpNodes(json: unknown): PipewireNode[] {
  let data: unknown;
  try {
    data = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return [];
  }
  const nodes: PipewireNode[] = [];
  for (const item of nodeListFromDump(data)) {
    const node = toPipewireNode(item);
    if (node) nodes.push(node);
  }
  return nodes;
}

export function parsePipewireConfig(text: unknown) {
  const quantum = Number.parseInt(/default\.clock\.quantum\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  const rate = Number.parseInt(/default\.clock\.rate\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  const minQuantum = Number.parseInt(/default\.clock\.min-quantum\s*=\s*(\d+)/.exec(String(text ?? ''))?.[1] ?? '0', 10);
  return { quantum: quantum || null, rate: rate || 48000, minQuantum: minQuantum || null };
}

export function countPipewireXruns(journalLines: readonly unknown[] = []) {
  let xruns = 0;
  let underruns = 0;
  for (const line of journalLines) {
    const text = String(line ?? '');
    if (/pipewire.*xrun/i.test(text)) xruns += 1;
    if (/underrun|dropout/i.test(text) && /pipewire|pulse/i.test(text)) underruns += 1;
  }
  return { xruns, underruns, total: xruns + underruns };
}

export function recommendPipewireLatencyProfile({
  xruns = 0,
  governor = 'unknown',
}: { xruns?: number; governor?: string } = {}) {
  const profile = {
    id: xruns > 5 ? 'stable' : 'low-latency',
    quantum: xruns > 5 ? 512 : 256,
    rate: 48000,
    minQuantum: xruns > 5 ? 128 : 64,
    confidence: 0.75,
    systemHints: [] as string[],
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
