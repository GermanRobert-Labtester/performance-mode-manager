// Unified hardware policy engine: dock, Bluetooth, camera, monitor profiles.

export const HARDWARE_EVENT_PROFILES = Object.freeze({
  dock_attach: {
    triggers: ['thunderbolt', 'usb-dock', 'displayport-mst'],
    actions: ['enable-external-display-profile', 'disable-usb-autosuspend-dock', 'raise-power-profile'],
  },
  dock_detach: {
    triggers: ['thunderbolt-remove'],
    actions: ['revert-display-profile', 'enable-battery-profile'],
  },
  bluetooth_headset: {
    triggers: ['bluez-connect-a2dp'],
    actions: ['prefer-high-quality-codec', 'disable-mic-unless-needed'],
  },
  usb_audio: {
    triggers: ['usb-audio-interface'],
    actions: ['usb-autosuspend-off', 'pipewire-low-latency'],
  },
  webcam_active: {
    triggers: ['v4l2-open'],
    actions: ['camera-privacy-indicator', 'raise-io-priority'],
  },
} as const);

export type HardwareEventId = keyof typeof HARDWARE_EVENT_PROFILES;
export interface HardwareEventMatch {
  id: string;
  triggers: readonly string[];
  actions: readonly string[];
}

export function matchHardwareEvent(deviceDescription: unknown = ''): HardwareEventMatch[] {
  const desc = String(deviceDescription).toLowerCase();
  const matched: HardwareEventMatch[] = [];
  for (const [id, profile] of Object.entries(HARDWARE_EVENT_PROFILES)) {
    if (profile.triggers.some(t => desc.includes(t.replace(/-/g, ' ')) || desc.includes(t))) {
      matched.push({ id, ...profile });
    }
  }
  return matched;
}

export function buildPolicyRule({
  eventId,
  actions,
  revertOnDisconnect = true,
}: { eventId: string; actions: readonly string[]; revertOnDisconnect?: boolean }) {
  const safeActions = actions.filter((action) => /^[a-z0-9-]+$/.test(action));
  return {
    eventId,
    actions: safeActions,
    revertOnDisconnect,
    udevTrigger: `SUBSYSTEM=="usb", ACTION=="add", RUN+="${safeActions.join(';')}"`,
    confidence: 0.7,
  };
}

export function summarizeHardwarePolicies(
  rules: ReadonlyArray<{ id?: string; eventId?: string }> = [],
) {
  const identifiers = rules.map((rule) => rule.eventId ?? rule.id ?? '');
  return {
    count: rules.length,
    dockRules: identifiers.filter(id => id.includes('dock')).length,
    audioRules: identifiers.filter(id => /bluetooth|audio/.test(id)).length,
  };
}
