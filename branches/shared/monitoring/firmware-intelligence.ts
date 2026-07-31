// Pure firmware/platform parsers, policies, and risk classification.

export const FIRMWARE_CATEGORIES = Object.freeze([
  'bios', 'cpu-microcode', 'gpu', 'ssd', 'wifi', 'dock', 'peripheral', 'display', 'other',
] as const);

export type FirmwareCategory = (typeof FIRMWARE_CATEGORIES)[number];

export const FIRMWARE_POLICY_ACTIONS = Object.freeze(['auto', 'notify', 'never', 'confirm'] as const);

export type FirmwarePolicyAction = (typeof FIRMWARE_POLICY_ACTIONS)[number];
export type FirmwareRisk = 'low' | 'medium' | 'high';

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
} satisfies Readonly<Record<FirmwareCategory, FirmwarePolicyAction>>);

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
} satisfies Readonly<Record<FirmwareCategory, FirmwareRisk>>);

interface FirmwareRawRecord {
  readonly [key: string]: unknown;
}

export interface NormalizedFirmwareDevice {
  readonly id: string | null;
  readonly name: string;
  readonly summary: string | null;
  readonly vendor: string | null;
  readonly version: string | null;
  readonly versionFormat: string | null;
  readonly plugin: string | null;
  readonly flags: readonly string[];
  readonly category: FirmwareCategory;
  readonly risk: FirmwareRisk;
  readonly updatable: boolean;
  readonly internal: boolean;
  readonly requiresReboot: boolean;
  readonly requiresAc: boolean;
  readonly removable: boolean;
}

export interface NormalizedFirmwareUpdate extends NormalizedFirmwareDevice {
  readonly updateVersion: string | null;
  readonly updateName: string;
  readonly severity: string | null;
  readonly description: string | null;
}

function isRecord(value: unknown): value is FirmwareRawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readValue(record: FirmwareRawRecord, primary: string, fallback: string): unknown {
  return record[primary] ?? record[fallback];
}

function readString(record: FirmwareRawRecord, primary: string, fallback: string): string | null {
  const value = readValue(record, primary, fallback);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readStringArray(record: FirmwareRawRecord, primary: string, fallback: string): string[] {
  const value = readValue(record, primary, fallback);
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function isFirmwareCategory(value: string): value is FirmwareCategory {
  return FIRMWARE_CATEGORIES.some(category => category === value);
}

function isFirmwarePolicyAction(value: unknown): value is FirmwarePolicyAction {
  return typeof value === 'string' && FIRMWARE_POLICY_ACTIONS.some(action => action === value);
}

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

type OemChannelKey = keyof typeof OEM_CHANNELS;
const OEM_CHANNEL_KEYS: readonly OemChannelKey[] = Object.freeze(['lenovo', 'dell']);

const FIRMWARE_CATEGORY_RULES: ReadonlyArray<{
  category: FirmwareCategory;
  match: (ctx: { name: string; summary: string; plugin: string; ids: string; flags: string[] }) => boolean;
}> = [
  { category: 'bios', match: ({ name, plugin }) => /system firmware|uefi system|bios/.test(name) || plugin === 'uefi_capsule' },
  { category: 'cpu-microcode', match: ({ name, ids }) => /ryzen|core|cpu|microcode/.test(name) || ids.includes('cpuid') },
  { category: 'ssd', match: ({ summary, ids }) => /nvme|ssd|solid state/.test(summary) || ids.includes('nvme') },
  { category: 'wifi', match: ({ name, summary, ids }) => /wireless|wifi|wlan|ax2/.test(name + summary + ids) },
  { category: 'dock', match: ({ name, summary }) => /dock|thunderbolt|usb4/.test(name + summary) },
  { category: 'display', match: ({ name, ids, plugin }) => /display|monitor|drm/.test(name + ids) || plugin === 'linux_display' },
  { category: 'gpu', match: ({ name, summary }) => /gpu|graphics|radeon|geforce|nvidia/.test(name + summary) },
  { category: 'peripheral', match: ({ flags }) => flags.includes('removable') },
  { category: 'peripheral', match: ({ name }) => /firmware|device firmware/.test(name) },
];

export function categorizeFwupdDevice(device: unknown = {}): FirmwareCategory {
  const record = isRecord(device) ? device : {};
  const name = (readString(record, 'Name', 'name') ?? '').toLowerCase();
  const summary = (readString(record, 'Summary', 'summary') ?? '').toLowerCase();
  const plugin = (readString(record, 'Plugin', 'plugin') ?? '').toLowerCase();
  const ids = readStringArray(record, 'InstanceIds', 'instanceIds').join(' ').toLowerCase();
  const flags = readStringArray(record, 'Flags', 'flags').map(flag => flag.toLowerCase());
  const ctx = { name, summary, plugin, ids, flags };
  return FIRMWARE_CATEGORY_RULES.find((rule) => rule.match(ctx))?.category ?? 'other';
}

export function normalizeFwupdDevice(raw: unknown = {}): NormalizedFirmwareDevice {
  const record = isRecord(raw) ? raw : {};
  const flags = readStringArray(record, 'Flags', 'flags');
  const category = categorizeFwupdDevice(record);
  return {
    id: readString(record, 'DeviceId', 'deviceId'),
    name: readString(record, 'Name', 'name') ?? 'Unknown device',
    summary: readString(record, 'Summary', 'summary'),
    vendor: readString(record, 'Vendor', 'vendor'),
    version: readString(record, 'Version', 'version'),
    versionFormat: readString(record, 'VersionFormat', 'versionFormat'),
    plugin: readString(record, 'Plugin', 'plugin'),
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

export function normalizeFwupdUpdate(raw: unknown = {}, device: unknown = {}): NormalizedFirmwareUpdate {
  const rawRecord = isRecord(raw) ? raw : {};
  const deviceRecord = isRecord(device) ? device : {};
  const normalized = normalizeFwupdDevice({ ...deviceRecord, ...rawRecord });
  return {
    ...normalized,
    updateVersion: readString(rawRecord, 'Version', 'version'),
    updateName: readString(rawRecord, 'Name', 'name') ?? normalized.name,
    severity: readString(rawRecord, 'Urgency', 'urgency'),
    description: readString(rawRecord, 'Description', 'description'),
  };
}

export function policyActionForUpdate(category: string, policies: unknown = DEFAULT_FIRMWARE_POLICIES): {
  action: FirmwarePolicyAction;
  category: string;
  risk: FirmwareRisk;
} {
  const policyRecord = isRecord(policies) ? policies : {};
  const categoryAction = isFirmwareCategory(category) ? policyRecord[category] : undefined;
  const fallbackAction = policyRecord.other;
  const action = isFirmwarePolicyAction(categoryAction)
    ? categoryAction
    : isFirmwarePolicyAction(fallbackAction)
      ? fallbackAction
      : 'notify';
  return { action, category, risk: isFirmwareCategory(category) ? CATEGORY_RISK[category] : 'medium' };
}

export function canScheduleFirmwareUpdate(device: unknown, context: unknown = {}): { ok: boolean; reasons: string[] } {
  const deviceRecord = isRecord(device) ? device : {};
  const contextRecord = isRecord(context) ? context : {};
  const reasons = [];
  const onAc = contextRecord.onAc === true;
  if (deviceRecord.requiresAc === true && !onAc) reasons.push('Requires AC power');
  const batteryPercent = typeof contextRecord.batteryPercent === 'number' && Number.isFinite(contextRecord.batteryPercent)
    ? contextRecord.batteryPercent
    : null;
  if (batteryPercent != null && batteryPercent < 25 && !onAc) {
    reasons.push('Battery below 25%');
  }
  if (deviceRecord.requiresReboot === true) reasons.push('Requires reboot/shutdown after install');
  return { ok: reasons.length === 0, reasons };
}

export function parseNvidiaGspFirmware(text: unknown): { gspVersion: string | null; firmwareStatus: string | null } {
  const raw = String(text ?? '');
  const gsp = /GSP Firmware Version\s*:\s*(\S+)/i.exec(raw);
  const enabled = /GPU Firmware\s*:\s*(\S+)/i.exec(raw) || /GSP Firmware\s*:\s*(\S+)/i.exec(raw);
  return {
    gspVersion: gsp ? gsp[1] : null,
    firmwareStatus: enabled ? enabled[1] : null,
  };
}

export function parseNvidiaVbios(text: unknown): string | null {
  const match = /VBIOS Version\s*:\s*(\S+)/i.exec(String(text ?? ''));
  return match ? match[1] : null;
}

export interface DrmCard {
  readonly card?: string;
  readonly vendor: string;
}

export interface OemChannelResolution {
  readonly vendor: string;
  readonly product: string;
  readonly channel: OemChannelKey | null;
  readonly supportUrl: string | null;
  readonly note: string | null;
}

export function parseHybridGpuState({
  drmCards = [],
  nvidiaPresent = false,
  primeOffload,
}: {
  drmCards?: readonly DrmCard[];
  nvidiaPresent?: boolean;
  primeOffload?: string | null;
}) {
  return {
    amdgpuCards: drmCards.filter(c => c.vendor === 'amd'),
    nvidiaPresent,
    primeOffload: primeOffload ?? null,
    hybridCapable: drmCards.some(c => c.vendor === 'amd') && nvidiaPresent,
  };
}

export function resolveOemChannel(vendor = '', product = ''): OemChannelResolution {
  const key = OEM_CHANNEL_KEYS.find(k => OEM_CHANNELS[k].vendorMatch.test(vendor));
  if (!key) return { vendor, product, channel: null, supportUrl: null, note: null };
  return {
    vendor,
    product,
    channel: key,
    supportUrl: OEM_CHANNELS[key].supportUrl,
    note: OEM_CHANNELS[key].note,
  };
}

export function parseLinuxRelevantReleaseNotes(text: unknown): string[] {
  const lines = String(text ?? '').split('\n');
  const hits = [];
  for (const line of lines) {
    if (/linux|amdgpu|i2c|touchpad|agesa|dmcub|acpi|wifi|bluetooth|s3|suspend/i.test(line)) {
      hits.push(line.trim());
    }
  }
  return hits.slice(0, 8);
}

export function parsePciGpuTopology(lines: readonly string[] = []) {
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

export function parsePciLinkWidth(text: unknown) {
  const lnkCap = /LnkCap:\s*.*Width x(\d+)/i.exec(String(text ?? ''));
  const lnkSta = /LnkSta:\s*.*Width x(\d+)/i.exec(String(text ?? ''));
  return {
    capWidth: lnkCap ? Number.parseInt(lnkCap[1], 10) : null,
    currentWidth: lnkSta ? Number.parseInt(lnkSta[1], 10) : null,
    degraded: lnkCap && lnkSta ? Number.parseInt(lnkSta[1], 10) < Number.parseInt(lnkCap[1], 10) : false,
  };
}

export function estimatePsuLoad({
  cpuW = 0,
  gpuW = 0,
  storageW = 0,
  fansW = 0,
  miscW = 15,
}: {
  cpuW?: number;
  gpuW?: number;
  storageW?: number;
  fansW?: number;
  miscW?: number;
} = {}, psuRatingW = 650) {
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

export type AdaptiveThermalAction =
  | { readonly type: 'ryzenadj-profile'; readonly profileId: 'battery' | 'compile' | 'gaming'; readonly reason: string }
  | { readonly type: 'gpu-dpm'; readonly level: 'low'; readonly reason: string };

export function recommendAdaptiveThermal({
  headroomC,
  throttling,
  onBattery,
}: {
  headroomC?: number | null;
  throttling?: boolean;
  onBattery?: boolean;
}): AdaptiveThermalAction[] {
  const actions: AdaptiveThermalAction[] = [];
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
