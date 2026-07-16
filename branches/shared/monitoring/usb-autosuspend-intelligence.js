// USB autosuspend policy parsing and per-device recommendations.

export const USB_POWER_PROFILES = Object.freeze({
  always_on: { control: 'on', autosuspendDelay: -1, label: 'Always on' },
  suspend_5m: { control: 'auto', autosuspendDelay: 300, label: 'Suspend after 5 minutes' },
  battery_only: { control: 'auto', autosuspendDelay: 60, label: 'Aggressive on battery' },
  disabled: { control: 'on', autosuspendDelay: -1, label: 'Disable autosuspend' },
});

export function parseUsbDevicePower({ name, vendor, product, control, autosuspendDelayMs }) {
  return {
    name: String(name ?? 'unknown'),
    vendorId: vendor ?? null,
    productId: product ?? null,
    control: control ?? 'unknown',
    autosuspendDelayMs: autosuspendDelayMs ?? null,
    autosuspendEnabled: control === 'auto',
  };
}

export function recommendUsbPolicy(device) {
  const name = String(device.name ?? '').toLowerCase();
  if (/mouse|keyboard|trackpad|touchpad|webcam|audio|dac|interface|bluetooth|dock|hub/i.test(name)) {
    return { profileId: 'always_on', reason: 'Input/audio/dock devices should not autosuspend', confidence: 0.9 };
  }
  if (/storage|mass storage|flash/i.test(name)) {
    return { profileId: 'suspend_5m', reason: 'Storage can safely autosuspend when idle', confidence: 0.7 };
  }
  return { profileId: 'suspend_5m', reason: 'Default balanced policy', confidence: 0.6 };
}

export function buildUdevRule(device, profileId) {
  const profile = USB_POWER_PROFILES[profileId] ?? USB_POWER_PROFILES.suspend_5m;
  const match = device.vendorId && device.productId
    ? `ATTR{idVendor}=="${device.vendorId}", ATTR{idProduct}=="${device.productId}"`
    : `ATTR{idVendor}=="????", ATTR{idProduct}=="????"`;
  return {
    rule: `SUBSYSTEM=="usb", ${match}, ATTR{power/control}="${profile.control}", ATTR{power/autosuspend_delay_ms}="${profile.autosuspendDelay >= 0 ? profile.autosuspendDelay * 1000 : -1}"`,
    profile: profile.label,
    verifyPath: `/sys/bus/usb/devices/*/power/control`,
  };
}

export function verifyUsbPolicyApplied(device, expectedProfileId) {
  const expected = USB_POWER_PROFILES[expectedProfileId];
  if (!expected) return { ok: false, reason: 'Unknown profile' };
  const controlOk = device.control === expected.control;
  return { ok: controlOk, controlOk, expected: expected.control, actual: device.control };
}