// Bluetooth audio profile/codec control center and fallback explainer.

export function parseBluetoothDeviceInfo(text: unknown) {
  const raw = String(text ?? '');
  const name = /Name:\s*(.+)/.exec(raw)?.[1]?.trim() ?? null;
  const connected = /Connected:\s*yes/i.test(raw);
  const paired = /Paired:\s*yes/i.test(raw);
  const uuid = /UUID:\s*(.+)/gi;
  const uuids = [...raw.matchAll(uuid)].flatMap((match) => (
    match[1] ? [match[1].trim()] : []
  ));
  return { name, connected, paired, uuids };
}

export function parsePipewireBluetoothNode(
  props: Readonly<Record<string, unknown>> = {},
) {
  return {
    device: props['device.name'] ?? props['node.name'] ?? null,
    profile: props['api.bluez5.profile'] ?? props['media.class'] ?? null,
    codec: props['api.bluez5.codec'] ?? props['codec'] ?? null,
    rate: props['audio.rate'] ?? null,
    channels: props['audio.channels'] ?? null,
    configSource: props['policy.context'] ?? 'wireplumber-default',
  };
}

export function explainCodecFallback({
  previous,
  current,
  micActive,
}: {
  previous?: { codec?: string | null };
  current?: { codec?: string | null };
  micActive?: unknown;
} = {}) {
  const reasons: Array<{ cause: string; message: string; confidence: number }> = [];
  if (micActive) {
    reasons.push({
      cause: 'microphone-active',
      message: 'Headset profile (HSP/HFP) switches to lower-quality codec when mic is active',
      confidence: 0.9,
    });
  }
  if (previous?.codec && current?.codec && previous.codec !== current.codec) {
    if (/ldac|aptx|aac/i.test(previous.codec) && /sbc/i.test(current.codec)) {
      reasons.push({
        cause: 'codec-negotiation',
        message: 'Negotiation fell back to SBC — check WirePlumber bluez5 codec priority',
        confidence: 0.8,
      });
    }
  }
  if (!reasons.length) {
    reasons.push({
      cause: 'policy-default',
      message: 'Check WirePlumber and BlueZ config for codec/profile defaults',
      confidence: 0.5,
    });
  }
  return reasons;
}
