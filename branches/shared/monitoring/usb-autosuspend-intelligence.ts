// USB autosuspend policy parsing and per-device recommendations.

export const USB_POWER_PROFILES = Object.freeze({
  always_on: { control: 'on', autosuspendDelay: -1, label: 'Always on' },
  suspend_5m: { control: 'auto', autosuspendDelay: 300, label: 'Suspend after 5 minutes' },
  battery_only: { control: 'auto', autosuspendDelay: 60, label: 'Aggressive on battery' },
  disabled: { control: 'on', autosuspendDelay: -1, label: 'Disable autosuspend' },
} as const);

export type UsbPowerProfileId = keyof typeof USB_POWER_PROFILES;

function isUsbPowerProfileId(value: unknown): value is UsbPowerProfileId {
  return typeof value === 'string' && Object.hasOwn(USB_POWER_PROFILES, value);
}

export interface UsbPowerDevice {
  name: string;
  vendorId: string | null;
  productId: string | null;
  control: string;
  autosuspendDelayMs: number | null;
  autosuspendEnabled: boolean;
}

function usbId(value: unknown): string | null {
  const id = String(value ?? '').trim().toLowerCase();
  return /^[0-9a-f]{4}$/.test(id) ? id : null;
}

export function parseUsbDevicePower({
  name,
  vendor,
  product,
  control,
  autosuspendDelayMs,
}: {
  name?: unknown;
  vendor?: unknown;
  product?: unknown;
  control?: unknown;
  autosuspendDelayMs?: unknown;
}): UsbPowerDevice {
  const delay = Number(autosuspendDelayMs);
  const normalizedControl = typeof control === 'string' ? control : 'unknown';
  return {
    name: String(name ?? 'unknown'),
    vendorId: usbId(vendor),
    productId: usbId(product),
    control: normalizedControl,
    autosuspendDelayMs: Number.isFinite(delay) ? delay : null,
    autosuspendEnabled: normalizedControl === 'auto',
  };
}

export function recommendUsbPolicy(device: Pick<UsbPowerDevice, 'name'>) {
  const name = String(device.name ?? '').toLowerCase();
  if (/mouse|keyboard|trackpad|touchpad|webcam|audio|dac|interface|bluetooth|dock|hub/i.test(name)) {
    return { profileId: 'always_on', reason: 'Input/audio/dock devices should not autosuspend', confidence: 0.9 };
  }
  if (/storage|mass storage|flash/i.test(name)) {
    return { profileId: 'suspend_5m', reason: 'Storage can safely autosuspend when idle', confidence: 0.7 };
  }
  return { profileId: 'suspend_5m', reason: 'Default balanced policy', confidence: 0.6 };
}

export function buildUdevRule(device: UsbPowerDevice, profileId: unknown) {
  const id: UsbPowerProfileId = isUsbPowerProfileId(profileId)
    ? profileId
    : 'suspend_5m';
  const profile = USB_POWER_PROFILES[id];
  const vendorId = usbId(device.vendorId);
  const productId = usbId(device.productId);
  const match = vendorId && productId
    ? `ATTR{idVendor}=="${vendorId}", ATTR{idProduct}=="${productId}"`
    : `ATTR{idVendor}=="????", ATTR{idProduct}=="????"`;
  return {
    rule: `SUBSYSTEM=="usb", ${match}, ATTR{power/control}="${profile.control}", ATTR{power/autosuspend_delay_ms}="${profile.autosuspendDelay >= 0 ? profile.autosuspendDelay * 1000 : -1}"`,
    profile: profile.label,
    verifyPath: `/sys/bus/usb/devices/*/power/control`,
  };
}

export function verifyUsbPolicyApplied(device: UsbPowerDevice, expectedProfileId: unknown) {
  if (!isUsbPowerProfileId(expectedProfileId)) {
    return { ok: false, reason: 'Unknown profile' };
  }
  const expected = USB_POWER_PROFILES[expectedProfileId];
  const controlOk = device.control === expected.control;
  return { ok: controlOk, controlOk, expected: expected.control, actual: device.control };
}
