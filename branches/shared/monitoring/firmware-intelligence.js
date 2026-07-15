// Pure firmware/platform parsers, policies, and risk classification.

export const FIRMWARE_CATEGORIES = Object.freeze([
  'bios', 'cpu-microcode', 'gpu', 'ssd', 'wifi', 'dock', 'peripheral', 'display', 'other',
]);

export const FIRMWARE_POLICY_ACTIONS = Object.freeze(['auto', 'notify', 'never', 'confirm']);

export const DEFAULT_FIRMWARE_POLICIES = Object.freeze({
  'cpu-microcode': 'auto',
  gpu: 'auto',
  ssd: 'notify',
  bios: 'confirm',
  wifi: 'notify',
  dock: 'never',
  peripheral: 'never',
  display: 'notify',
  other: 'notify',
});

export const CATEGORY_RISK = Object.freeze({
  'cpu-microcode': 'low',
  gpu: 'low',
  ssd: 'medium',
  bios: 'high',
  wifi: 'medium',
  dock: 'high',
  peripheral: 'high',
  display: 'medium',
  other: 'medium',
});

const OEM_CHANNELS = Object.freeze({
  lenovo: {
    vendorMatch: /lenovo/i,
    supportUrl: 'https://pcsupport.lenovo.com/us/en/products/laptops/ideapad/ideapad-slim-3-series/ideapad-slim-3-15abr8/downloads',
    note: 'Check Lenovo Vantage/support page for BIOS releases that may precede LVFS.',
  },
  dell: {
    vendorMatch: /dell/i,
    supportUrl: 'https://www.dell.com/support/home/en-us',
    note: 'Dell Command Update may publish BIOS before LVFS.',
  },
});

export function categorizeFwupdDevice(device = {}) {
  const name = String(device.Name ?? device.name ?? '').toLowerCase();
  const summary = String(device.Summary ?? device.summary ?? '').toLowerCase();
  const plugin = String(device.Plugin ?? device.plugin ?? '').toLowerCase();
  const ids = (device.InstanceIds ?? device.instanceIds ?? []).join(' ').toLowerCase();

  if (/system firmware|uefi system|bios/.test(name) || plugin === 'uefi_capsule') return 'bios';
  if (/ryzen|core|cpu|microcode/.test(name) || ids.includes('cpuid')) return 'cpu-microcode';
  if (/nvme|ssd|solid state/.test(summary) || ids.includes('nvme')) return 'ssd';
  if (/wireless|wifi|wlan|ax2/.test(name + summary + ids)) return 'wifi';
  if (/dock|thunderbolt|usb4/.test(name + summary)) return 'dock';
  if (/display|monitor|drm/.test(name + ids) || plugin === 'linux_display') return 'display';
  if (/gpu|graphics|radeon|geforce|nvidia/.test(name + summary)) return 'gpu';
  if (device.Flags?.includes?.('removable') || device.flags?.includes?.('removable')) return 'peripheral';
  if (/firmware|device firmware/.test(name)) return 'peripheral';
  return 'other';
}

export function normalizeFwupdDevice(raw = {}) {
  const flags = raw.Flags ?? raw.flags ?? [];
  const category = categorizeFwupdDevice(raw);
  return {
    id: raw.DeviceId ?? raw.deviceId ?? null,
    name: raw.Name ?? raw.name ?? 'Unknown device',
    summary: raw.Summary ?? raw.summary ?? null,
    vendor: raw.Vendor ?? raw.vendor ?? null,
    version: raw.Version ?? raw.version ?? null,
    versionFormat: raw.VersionFormat ?? raw.versionFormat ?? null,
    plugin: raw.Plugin ?? raw.plugin ?? null,
    flags,
    category,
    risk: CATEGORY_RISK[category] ?? 'medium',
    updatable: flags.includes('updatable') || flags.includes('Updatable'),
    internal: flags.includes('internal') || flags.includes('Internal'),
    requiresReboot: flags.some(f => /shutdown|reboot|external power/i.test(String(f))),
    requiresAc: flags.some(f => /external power|ac/i.test(String(f))),
    removable: flags.includes('removable') || flags.includes('Removable'),
  };
}

export function normalizeFwupdUpdate(raw = {}, device = {}) {
  const normalized = normalizeFwupdDevice({ ...device, ...raw });
  return {
    ...normalized,
    updateVersion: raw.Version ?? raw.version ?? null,
    updateName: raw.Name ?? raw.name ?? normalized.name,
    severity: raw.Urgency ?? raw.urgency ?? null,
    description: raw.Description ?? raw.description ?? null,
  };
}

export function policyActionForUpdate(category, policies = DEFAULT_FIRMWARE_POLICIES) {
  const action = policies[category] ?? policies.other ?? 'notify';
  return { action, category, risk: CATEGORY_RISK[category] ?? 'medium' };
}

export function canScheduleFirmwareUpdate(device, context = {}) {
  const reasons = [];
  if (device.requiresAc && !context.onAc) reasons.push('Requires AC power');
  if (context.batteryPercent != null && context.batteryPercent < 25 && !context.onAc) {
    reasons.push('Battery below 25%');
  }
  if (device.requiresReboot) reasons.push('Requires reboot/shutdown after install');
  return { ok: reasons.length === 0, reasons };
}

export function parseNvidiaGspFirmware(text) {
  const raw = String(text ?? '');
  const gsp = /GSP Firmware Version\s*:\s*(\S+)/i.exec(raw);
  const enabled = /GPU Firmware\s*:\s*(\S+)/i.exec(raw) || /GSP Firmware\s*:\s*(\S+)/i.exec(raw);
  return {
    gspVersion: gsp ? gsp[1] : null,
    firmwareStatus: enabled ? enabled[1] : null,
  };
}

export function parseNvidiaVbios(text) {
  const match = /VBIOS Version\s*:\s*(\S+)/i.exec(String(text ?? ''));
  return match ? match[1] : null;
}

export function parseHybridGpuState({ drmCards = [], nvidiaPresent = false, primeOffload }) {
  return {
    amdgpuCards: drmCards.filter(c => c.vendor === 'amd'),
    nvidiaPresent,
    primeOffload: primeOffload ?? null,
    hybridCapable: drmCards.some(c => c.vendor === 'amd') && nvidiaPresent,
  };
}

export function resolveOemChannel(vendor = '', product = '') {
  const key = Object.keys(OEM_CHANNELS).find(k => OEM_CHANNELS[k].vendorMatch.test(vendor));
  if (!key) return { vendor, product, channel: null };
  return {
    vendor,
    product,
    channel: key,
    ...OEM_CHANNELS[key],
  };
}

export function parseLinuxRelevantReleaseNotes(text) {
  const lines = String(text ?? '').split('\n');
  const hits = [];
  for (const line of lines) {
    if (/linux|amdgpu|i2c|touchpad|agesa|dmcub|acpi|wifi|bluetooth|s3|suspend/i.test(line)) {
      hits.push(line.trim());
    }
  }
  return hits.slice(0, 8);
}

export function parsePciGpuTopology(lines) {
  const entries = [];
  for (const line of lines ?? []) {
    const match = /^([0-9a-f:.]+)\s+(.+?)\s+\[([0-9a-f]{4}):([0-9a-f]{4})\]/i.exec(line.trim());
    if (!match) continue;
    const cls = match[2];
    if (!/vga|3d|display/i.test(cls)) continue;
    entries.push({
      slot: match[1],
      description: cls,
      vendorId: match[3],
      deviceId: match[4],
      isAmd: match[3] === '1002',
      isNvidia: match[3] === '10de',
    });
  }
  return entries;
}

export function parsePciLinkWidth(text) {
  const lnkCap = /LnkCap:\s*.*Width x(\d+)/i.exec(String(text ?? ''));
  const lnkSta = /LnkSta:\s*.*Width x(\d+)/i.exec(String(text ?? ''));
  return {
    capWidth: lnkCap ? Number.parseInt(lnkCap[1], 10) : null,
    currentWidth: lnkSta ? Number.parseInt(lnkSta[1], 10) : null,
    degraded: lnkCap && lnkSta ? Number.parseInt(lnkSta[1], 10) < Number.parseInt(lnkCap[1], 10) : false,
  };
}

export function estimatePsuLoad({ cpuW = 0, gpuW = 0, storageW = 0, fansW = 0, miscW = 15 } = {}, psuRatingW = 650) {
  const totalW = cpuW + gpuW + storageW + fansW + miscW;
  const loadPct = psuRatingW > 0 ? (totalW / psuRatingW) * 100 : null;
  let efficiencyBand = 'unknown';
  if (loadPct != null) {
    if (loadPct < 20) efficiencyBand = 'low-efficiency';
    else if (loadPct <= 80) efficiencyBand = 'efficient';
    else efficiencyBand = 'near-capacity';
  }
  return { totalW, loadPct, psuRatingW, efficiencyBand };
}

export function recommendAdaptiveThermal({ headroomC, throttling, onBattery }) {
  const actions = [];
  if (headroomC != null && headroomC < 5) {
    actions.push({ type: 'ryzenadj-profile', profileId: 'battery', reason: 'Critical thermal headroom' });
    actions.push({ type: 'gpu-dpm', level: 'low', reason: 'Reduce GPU power' });
  } else if (headroomC != null && headroomC < 15) {
    actions.push({ type: 'ryzenadj-profile', profileId: 'compile', reason: 'Limited thermal headroom' });
  } else if (!onBattery && !throttling) {
    actions.push({ type: 'ryzenadj-profile', profileId: 'gaming', reason: 'Thermal headroom available' });
  }
  return actions;
}