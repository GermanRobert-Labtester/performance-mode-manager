export function parseInterrupts(text) {
  const lines = String(text).split('\n'); const cpus = (lines[0].match(/CPU\d+/g) ?? []).length;
  return { cpus, irqs: lines.slice(1).map(line => { const match = /^\s*(\d+):\s+(.+)$/.exec(line); if (!match) return null; const label = match[2]; const kind = /nvme/i.test(label) ? 'nvme' : /usb/i.test(label) ? 'usb' : /eth|wifi|wlan/i.test(label) ? 'network' : /snd|audio/i.test(label) ? 'audio' : /gpu|amdgpu|nvidia/i.test(label) ? 'gpu' : 'other'; return { irq: Number(match[1]), label, kind }; }).filter(Boolean) };
}
export function validAffinityList(value) { return typeof value === 'string' && /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(value) && value !== '0-0'; }
