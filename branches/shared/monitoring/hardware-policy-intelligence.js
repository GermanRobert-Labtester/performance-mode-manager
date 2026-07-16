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
});

export function matchHardwareEvent(deviceDescription = '') {
  const desc = String(deviceDescription).toLowerCase();
  const matched = [];
  for (const [id, profile] of Object.entries(HARDWARE_EVENT_PROFILES)) {
    if (profile.triggers.some(t => desc.includes(t.replace(/-/g, ' ')) || desc.includes(t))) {
      matched.push({ id, ...profile });
    }
  }
  return matched;
}

export function buildPolicyRule({ eventId, actions, revertOnDisconnect = true }) {
  return {
    eventId,
    actions,
    revertOnDisconnect,
    udevTrigger: `SUBSYSTEM=="usb", ACTION=="add", RUN+="${actions.join(';')}"`,
    confidence: 0.7,
  };
}

export function summarizeHardwarePolicies(rules = []) {
  return {
    count: rules.length,
    dockRules: rules.filter(r => r.eventId?.includes('dock')).length,
    audioRules: rules.filter(r => /bluetooth|audio/.test(r.eventId ?? '')).length,
  };
}