// Disk health: SMART/NVMe, btrfs/mdadm, scrub recency, filesystem risk score.

export interface SmartHealth {
  passed: boolean;
  reallocated: number;
  pending: number;
  temperatureC: number | null;
}

export interface NvmeSmartHealth {
  criticalWarning: number;
  percentageUsed: number;
  temperatureC: number | null;
  mediaErrors: number;
}

export interface MdadmHealth {
  state: string;
  degraded: boolean;
  raid: string | null;
  activeDevices: number;
  failedDevices: number;
}

export interface FilesystemRiskInput {
  smart?: Partial<SmartHealth>;
  nvme?: Partial<NvmeSmartHealth>;
  mdadm?: Partial<MdadmHealth>;
  freePercent?: number;
  scrubDaysAgo?: number | null;
}

export function parseSmartctlHealth(text: unknown): SmartHealth {
  const raw = String(text ?? '');
  const passed = /PASSED|OK/i.test(raw);
  const reallocated = Number.parseInt(/Reallocated_Sector_Ct.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  const pending = Number.parseInt(/Current_Pending_Sector.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  const temp = Number.parseInt(/Temperature.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  return { passed, reallocated, pending, temperatureC: temp || null };
}

export function parseNvmeSmartLog(text: unknown): NvmeSmartHealth {
  const raw = String(text ?? '');
  const critical = /critical_warning\s*:\s*0x([\da-f]+)/i.exec(raw);
  const pctUsed = Number.parseInt(/percentage_used\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  const temp = Number.parseInt(/temperature\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  const mediaErrors = Number.parseInt(/media_errors\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  return {
    criticalWarning: critical ? Number.parseInt(critical[1], 16) : 0,
    percentageUsed: pctUsed,
    temperatureC: temp || null,
    mediaErrors,
  };
}

export function parseBtrfsScrubStatus(text: unknown) {
  const raw = String(text ?? '');
  const running = /scrub started/i.test(raw);
  const finished = /scrub finished/i.test(raw);
  const last = /last scrub.*?(\d{4}-\d{2}-\d{2})/i.exec(raw)?.[1] ?? null;
  return { running, finished, lastScrubDate: last };
}

export function parseMdadmDetail(text: unknown): MdadmHealth {
  const raw = String(text ?? '');
  const state = /State\s*:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? 'unknown';
  const degraded = /degraded/i.test(state);
  const raid = /Raid Level\s*:\s*(\S+)/i.exec(raw)?.[1] ?? null;
  const active = Number.parseInt(/Active Devices\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  const failed = Number.parseInt(/Failed Devices\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  return { state, degraded, raid, activeDevices: active, failedDevices: failed };
}

type RiskFactor = { delta: number; label: string };

function collectFilesystemRiskFactors({
  smart = {},
  nvme = {},
  mdadm = {},
  freePercent = 100,
  scrubDaysAgo = null,
}: FilesystemRiskInput): RiskFactor[] {
  const factors: RiskFactor[] = [];
  if (!smart.passed && smart.passed !== undefined) factors.push({ delta: 40, label: 'SMART health failed' });
  if ((smart.reallocated ?? 0) > 0) factors.push({ delta: 15, label: 'Reallocated sectors' });
  if ((nvme.percentageUsed ?? 0) > 80) factors.push({ delta: 10, label: 'NVMe endurance high' });
  if ((nvme.mediaErrors ?? 0) > 0) factors.push({ delta: 20, label: 'NVMe media errors' });
  if (mdadm.degraded) factors.push({ delta: 35, label: 'RAID array degraded' });
  if (scrubDaysAgo != null && scrubDaysAgo > 90) factors.push({ delta: 10, label: 'Btrfs scrub overdue' });
  if (freePercent < 10) factors.push({ delta: 15, label: 'Low free space' });
  const hotDrive = (nvme.temperatureC ?? 0) > 70 || (smart.temperatureC ?? 0) > 55;
  if (hotDrive) factors.push({ delta: 10, label: 'Elevated drive temperature' });
  return factors;
}

export function computeFilesystemRiskScore(input: FilesystemRiskInput = {}) {
  const factors = collectFilesystemRiskFactors(input);
  const score = Math.max(0, 100 - factors.reduce((sum, f) => sum + f.delta, 0));
  const level = score >= 80 ? 'good' : score >= 50 ? 'warning' : 'critical';
  return { score, level, factors: factors.map(f => f.label) };
}
