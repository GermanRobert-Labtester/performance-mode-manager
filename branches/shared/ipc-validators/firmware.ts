export const FIRMWARE_CATEGORIES = new Set([
  'bios',
  'cpu-microcode',
  'gpu',
  'ssd',
  'wifi',
  'dock',
  'peripheral',
  'display',
  'other',
]);

export const FIRMWARE_POLICY_ACTIONS = new Set(['auto', 'notify', 'never', 'confirm']);

export function asFirmwareCategory(value: unknown): string | null {
  if (typeof value !== 'string' || !FIRMWARE_CATEGORIES.has(value)) return null;
  return value;
}

export function asFirmwarePolicyAction(value: unknown): string | null {
  if (typeof value !== 'string' || !FIRMWARE_POLICY_ACTIONS.has(value)) return null;
  return value;
}

export function asFwupdDeviceId(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[a-f0-9]{32,64}$/i.test(value)) return null;
  return value;
}

export function asFwupdDeviceIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) return null;
  const ids = [];
  for (const row of value) {
    const id = asFwupdDeviceId(row);
    if (!id) return null;
    ids.push(id);
  }
  return ids;
}

export function asBatteryThreshold(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 40 || n > 100) return null;
  return Math.round(n);
}
