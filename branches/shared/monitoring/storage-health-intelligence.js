// Disk health: SMART/NVMe, btrfs/mdadm, scrub recency, filesystem risk score.

export function parseSmartctlHealth(text) {
  const raw = String(text ?? '');
  const passed = /PASSED|OK/i.test(raw);
  const reallocated = Number.parseInt(/Reallocated_Sector_Ct.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  const pending = Number.parseInt(/Current_Pending_Sector.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  const temp = Number.parseInt(/Temperature.*?(\d+)\s*$/m.exec(raw)?.[1] ?? '0', 10);
  return { passed, reallocated, pending, temperatureC: temp || null };
}

export function parseNvmeSmartLog(text) {
  const raw = String(text ?? '');
  const critical = /critical_warning\s*:\s*0x(\d+)/i.exec(raw);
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

export function parseBtrfsScrubStatus(text) {
  const raw = String(text ?? '');
  const running = /scrub started/i.test(raw);
  const finished = /scrub finished/i.test(raw);
  const last = /last scrub.*?(\d{4}-\d{2}-\d{2})/i.exec(raw)?.[1] ?? null;
  return { running, finished, lastScrubDate: last };
}

export function parseMdadmDetail(text) {
  const raw = String(text ?? '');
  const state = /State\s*:\s*(.+)/i.exec(raw)?.[1]?.trim() ?? 'unknown';
  const degraded = /degraded/i.test(state);
  const raid = /Raid Level\s*:\s*(\S+)/i.exec(raw)?.[1] ?? null;
  const active = Number.parseInt(/Active Devices\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  const failed = Number.parseInt(/Failed Devices\s*:\s*(\d+)/i.exec(raw)?.[1] ?? '0', 10);
  return { state, degraded, raid, activeDevices: active, failedDevices: failed };
}

export function computeFilesystemRiskScore({
  smart = {},
  nvme = {},
  mdadm = {},
  freePercent = 100,
  scrubDaysAgo = null,
} = {}) {
  let score = 100;
  const factors = [];
  if (!smart.passed && smart.passed !== undefined) { score -= 40; factors.push('SMART health failed'); }
  if ((smart.reallocated ?? 0) > 0) { score -= 15; factors.push('Reallocated sectors'); }
  if ((nvme.percentageUsed ?? 0) > 80) { score -= 10; factors.push('NVMe endurance high'); }
  if ((nvme.mediaErrors ?? 0) > 0) { score -= 20; factors.push('NVMe media errors'); }
  if (mdadm.degraded) { score -= 35; factors.push('RAID array degraded'); }
  if (scrubDaysAgo != null && scrubDaysAgo > 90) { score -= 10; factors.push('Btrfs scrub overdue'); }
  if (freePercent < 10) { score -= 15; factors.push('Low free space'); }
  if ((nvme.temperatureC ?? 0) > 70 || (smart.temperatureC ?? 0) > 55) {
    score -= 10;
    factors.push('Elevated drive temperature');
  }
  return {
    score: Math.max(0, score),
    level: score >= 80 ? 'good' : score >= 50 ? 'warning' : 'critical',
    factors,
  };
}