export type IrqKind = 'nvme' | 'usb' | 'network' | 'audio' | 'gpu' | 'other';

export interface ParsedIrq {
  irq: number;
  label: string;
  kind: IrqKind;
}

export interface ParsedInterrupts {
  cpus: number;
  irqs: ParsedIrq[];
}

const IRQ_KIND_RULES: ReadonlyArray<{ kind: IrqKind; pattern: RegExp }> = [
  { kind: 'nvme', pattern: /nvme/i },
  { kind: 'usb', pattern: /usb/i },
  { kind: 'network', pattern: /eth|wifi|wlan/i },
  { kind: 'audio', pattern: /snd|audio/i },
  { kind: 'gpu', pattern: /gpu|amdgpu|nvidia/i },
];

function irqKind(label: string): IrqKind {
  return IRQ_KIND_RULES.find((rule) => rule.pattern.test(label))?.kind ?? 'other';
}

export function parseInterrupts(text: unknown): ParsedInterrupts {
  const lines = String(text ?? '').split('\n');
  const cpus = (lines[0]?.match(/CPU\d+/g) ?? []).length;
  const irqs: ParsedIrq[] = [];
  for (const line of lines.slice(1)) {
    const match = /^\s*(\d+):\s+(.+)$/.exec(line);
    const rawIrq = match?.[1];
    const label = match?.[2];
    if (!rawIrq || !label) continue;
    const irq = Number.parseInt(rawIrq, 10);
    if (!Number.isSafeInteger(irq)) continue;
    irqs.push({ irq, label, kind: irqKind(label) });
  }
  return { cpus, irqs };
}

export function validAffinityList(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(value)
    && value !== '0-0';
}
