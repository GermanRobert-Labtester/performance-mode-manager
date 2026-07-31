// Classifies raw kernel/system log messages by subsystem and collapses
// syslog priority into a UI severity, so the GUI canvas overlay and the TUI
// sparkline markers share one classification instead of two.

const SUBSYSTEM_RULES = [
  { id: 'amdgpu-dmcub', label: 'AMD GPU (DMCUB)', pattern: /amdgpu.*(dmcub|dmub)/i },
  { id: 'amdgpu', label: 'AMD GPU', pattern: /amdgpu/i },
  { id: 'i2c', label: 'I2C', pattern: /i2c/i },
  { id: 'bluetooth', label: 'Bluetooth', pattern: /bluetooth|hci\d/i },
  { id: 'pipewire', label: 'PipeWire', pattern: /pipewire|wireplumber/i },
  { id: 'usb', label: 'USB', pattern: /\busb\d?\b/i },
  { id: 'thermal', label: 'Thermal', pattern: /thermal/i },
  { id: 'oom', label: 'Out of memory', pattern: /out of memory|oom[-_]kill/i },
  { id: 'acpi', label: 'ACPI', pattern: /\bacpi\b/i },
  { id: 'disk', label: 'Disk/Storage', pattern: /\b(ata\d|nvme\d|sd[a-z])\b/i },
  { id: 'network', label: 'Network', pattern: /\b(eth\d|wlan\d|iwlwifi|r8169|e1000|rtl8822)\b/i },
  { id: 'kwin', label: 'KWin Compositor', pattern: /kwin|compositor|event processing lagging/i },
] as const;

export type KernelEventSeverity = 'critical' | 'error' | 'warning' | 'info';
export type KernelSubsystemId = (typeof SUBSYSTEM_RULES)[number]['id'] | 'other';

export function classifySubsystem(message: unknown): { id: KernelSubsystemId; label: string } {
  const text = String(message ?? '');
  for (const rule of SUBSYSTEM_RULES) {
    if (rule.pattern.test(text)) return { id: rule.id, label: rule.label };
  }
  return { id: 'other', label: 'Other' };
}

export function priorityToSeverity(priority: unknown): KernelEventSeverity {
  const value = Number(priority);
  if (!Number.isFinite(value)) return 'info';
  if (value <= 2) return 'critical';
  if (value <= 3) return 'error';
  if (value <= 4) return 'warning';
  return 'info';
}

export function classifyEvent({
  message,
  priority,
}: { message: unknown; priority: unknown }) {
  const { id, label } = classifySubsystem(message);
  return {
    subsystem: id,
    subsystemLabel: label,
    severity: priorityToSeverity(priority),
  };
}

export const SUBSYSTEM_IDS: readonly KernelSubsystemId[] = [
  ...SUBSYSTEM_RULES.map((rule) => rule.id),
  'other',
];
