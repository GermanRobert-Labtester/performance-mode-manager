// Unified GPU overview, VRAM, power, ROCm readiness, DRM/KMS, firmware.

export function parseNvidiaSmiQuery(text) {
  const gpus = [];
  let current = {};
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current.name) gpus.push(current);
      current = {};
      continue;
    }
    const match = /^([^:]+):\s*(.+)/.exec(trimmed);
    if (match) current[match[1].trim().replace(/\s+/g, '_').toLowerCase()] = match[2].trim();
  }
  if (current.name) gpus.push(current);
  return gpus;
}

export function parseAmdGpuHwmon(sensors = []) {
  return sensors.filter(s => /amdgpu|card/i.test(s.label ?? s.chip ?? ''));
}

export function buildUnifiedGpuOverview({ nvidia = [], amd = [] } = {}) {
  const cards = [
    ...nvidia.map((g, i) => ({
      vendor: 'nvidia',
      index: i,
      name: g.name ?? g.product_name ?? 'NVIDIA GPU',
      driver: g.driver_version ?? null,
      vramUsedMb: Number.parseInt(g.memory_used ?? g.used_memory ?? '0', 10) || null,
      vramTotalMb: Number.parseInt(g.memory_total ?? g.total_memory ?? '0', 10) || null,
      tempC: Number.parseFloat(g.temperature_gpu ?? g.temp ?? ''),
      powerW: Number.parseFloat(g.power_draw ?? g.power ?? ''),
      clocksMhz: Number.parseInt(g.clocks_gr ?? g.sclk ?? '0', 10) || null,
    })),
    ...amd.map((g, i) => ({
      vendor: 'amd',
      index: i,
      name: g.name ?? 'AMD GPU',
      driver: g.driver ?? 'amdgpu',
      vramUsedMb: g.vramUsedMb ?? null,
      vramTotalMb: g.vramTotalMb ?? null,
      tempC: g.tempC ?? null,
      powerW: g.powerW ?? null,
      clocksMhz: g.sclkMhz ?? null,
    })),
  ];
  return { cards, count: cards.length };
}

export function parseVramByProcess(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\d+)\s+(\S+)\s+(\d+)\s*MiB/.exec(line);
    if (match) {
      rows.push({
        pid: Number.parseInt(match[1], 10),
        comm: match[2],
        vramMb: Number.parseInt(match[3], 10),
      });
    }
  }
  return rows.sort((a, b) => b.vramMb - a.vramMb);
}

export function adviseGpuPowerLimit({ vendor = 'nvidia', currentW = 0, maxW = 0, onBattery = false } = {}) {
  const suggestions = [];
  if (onBattery && currentW > maxW * 0.8) {
    suggestions.push(`Lower power limit toward ${Math.round(maxW * 0.6)}W on battery.`);
  }
  return {
    vendor,
    currentW,
    maxW,
    suggestedW: onBattery ? Math.round(maxW * 0.65) : maxW,
    suggestions,
    nvidiaCommand: vendor === 'nvidia' ? `nvidia-smi -pl ${onBattery ? Math.round(maxW * 0.65) : maxW}` : null,
  };
}

export function assessRocmReadiness({ kfdPresent = false, renderGroup = false, videoGroup = false, dmesg = '' } = {}) {
  const issues = [];
  if (!kfdPresent) issues.push('/dev/kfd missing — ROCm compute unavailable');
  if (!renderGroup) issues.push('User not in render group');
  if (!videoGroup) issues.push('User not in video group');
  if (/amdgpu.*failed/i.test(dmesg)) issues.push('amdgpu errors in dmesg');
  const ready = issues.length === 0;
  return { ready, issues, level: ready ? 'ok' : issues.length <= 1 ? 'warning' : 'critical' };
}

export function parseDrmConnectors(text) {
  const connectors = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const conn = /^(\S+)\s+(\S+)\s+(\d+)\s+(\d+)\s+([0-9a-fx]+)\s+([0-9a-fx]+)/.exec(line);
    if (conn) {
      current = { id: conn[1], status: conn[2], width: Number.parseInt(conn[3], 10), height: Number.parseInt(conn[4], 10) };
      connectors.push(current);
    }
  }
  return connectors;
}

export function parseAmdgpuFirmwareInfo(text) {
  const versions = {};
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\S+):\s*(.+)/.exec(line.trim());
    if (match) versions[match[1]] = match[2].trim();
  }
  return versions;
}

export function adviseNvidiaDpm({ persistenceMode = null, driverVersion = null } = {}) {
  return {
    persistenceMode,
    driverVersion,
    suggestion: 'Set NVreg_DynamicPowerManagement=0x02 for laptop hybrid graphics if resume glitches occur.',
    sysfsNote: 'RTD3 transitions visible in /proc/driver/nvidia/gpus/*/information',
  };
}