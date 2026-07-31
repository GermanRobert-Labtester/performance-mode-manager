// Live system-data row builders for the global search index.

export interface ProviderRow {
  id: string;
  title: string;
  subtitle?: string;
  keywords?: string;
  data?: Record<string, unknown>;
}

interface SnapshotService {
  getSnapshot?(): Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function recordAt(record: Record<string, unknown> | null, key: string): Record<string, unknown> | null {
  const value = record?.[key];
  return isRecord(value) ? value : null;
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function textOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export async function loadMemoryRows(
  linuxWide: SnapshotService | undefined,
  navActionId: string,
): Promise<ProviderRow[]> {
  const snapshot = await linuxWide?.getSnapshot?.();
  const subsystems = recordAt(isRecord(snapshot) ? snapshot : null, 'subsystems');
  const mem = recordAt(subsystems, 'memory');
  if (!mem) return [];
  const rows: ProviderRow[] = [];
  const oomDashboard = recordAt(mem, 'oomDashboard');
  for (const proc of asRecordArray(oomDashboard?.topKillCandidates).slice(0, 12)) {
    rows.push({
      id: `oom:${String(proc.pid ?? '')}`,
      title: `${textOf(proc.comm)} (OOM ${String(proc.oomScore ?? '')})`,
      subtitle: `pid ${String(proc.pid ?? '')} · ${String(proc.bandLabel ?? proc.band ?? '')}`,
      keywords: `oom ${textOf(proc.comm)} ${String(proc.pid ?? '')}`,
      data: { pid: proc.pid, navActionId },
    });
  }
  const swappiness = recordAt(mem, 'swappiness');
  if (swappiness?.shouldChange === true) {
    rows.push({
      id: 'swappiness',
      title: `swappiness ${String(swappiness.current ?? '')} → ${String(swappiness.recommended ?? '')}`,
      subtitle: textOf(swappiness.reason),
      keywords: 'swappiness vm memory swap',
      data: { navActionId },
    });
  }
  const oomTimeline = recordAt(mem, 'oomTimeline');
  const oomTotal = finiteNumber(oomTimeline?.total);
  if (oomTotal > 0) {
    rows.push({
      id: 'oom-timeline',
      title: `${oomTotal} recent OOM kill(s)`,
      subtitle: 'Kernel log OOM events',
      keywords: 'oom kill oom-killer memory',
      data: { navActionId },
    });
  }
  return rows;
}

export async function loadSecurityRows(
  linuxWide: SnapshotService | undefined,
  navActionId: string,
): Promise<ProviderRow[]> {
  const snapshot = await linuxWide?.getSnapshot?.();
  const surface = recordAt(isRecord(snapshot) ? snapshot : null, 'surface');
  const selinux = recordAt(surface, 'selinux');
  const appArmor = recordAt(surface, 'apparmor');
  const mac = recordAt(surface, 'mac');
  if (selinux?.available !== true && appArmor?.available !== true) return [];
  const rows: ProviderRow[] = [];
  const framework = recordAt(mac, 'framework');
  if (framework?.primary) {
    rows.push({
      id: 'mac-framework',
      title: `MAC: ${String(framework.label ?? framework.primary)}`,
      subtitle: `SELinux ${String(selinux?.enforcing ?? '—')}`,
      keywords: 'selinux apparmor mac security',
      data: { navActionId },
    });
  }
  const timeline = recordAt(selinux, 'timeline');
  for (const offender of asRecordArray(timeline?.topOffenders).slice(0, 8)) {
    rows.push({
      id: `avc:${textOf(offender.comm)}`,
      title: `SELinux denial: ${textOf(offender.comm)}`,
      subtitle: `${String(offender.count ?? '')} denial(s)`,
      keywords: `selinux avc denied ${textOf(offender.comm)}`,
      data: { navActionId },
    });
  }
  for (const fix of asRecordArray(selinux?.fixes).slice(0, 5)) {
    rows.push({
      id: `fix:${String(fix.id ?? '')}`,
      title: textOf(fix.title),
      subtitle: textOf(fix.type),
      keywords: `selinux ${textOf(fix.type)} ${textOf(fix.title)}`,
      data: { navActionId },
    });
  }
  return rows;
}

export async function loadLinuxWideRows(
  linuxWide: SnapshotService | undefined,
  navActionId: string,
): Promise<ProviderRow[]> {
  const snapshot = await linuxWide?.getSnapshot?.();
  const subsystems = recordAt(isRecord(snapshot) ? snapshot : null, 'subsystems');
  if (!subsystems) return [];
  const rows: ProviderRow[] = [];
  const gpuOverview = recordAt(recordAt(subsystems, 'gpu'), 'overview');
  if (finiteNumber(gpuOverview?.count) > 0) {
    rows.push({
      id: 'gpu-overview',
      title: `${finiteNumber(gpuOverview?.count)} GPU(s) detected`,
      subtitle: 'VRAM and thermals',
      keywords: 'gpu nvidia amdgpu vram',
      data: { navActionId },
    });
  }
  const timeReport = recordAt(recordAt(subsystems, 'timeSync'), 'report');
  if (timeReport && timeReport.healthy === false) {
    const blockers = Array.isArray(timeReport.blockers) ? timeReport.blockers : [];
    rows.push({
      id: 'clock-drift',
      title: 'Clock sync degraded',
      subtitle: textOf(blockers[0]),
      keywords: 'chrony ntp clock time sync',
      data: { navActionId },
    });
  }
  const storageRisk = recordAt(recordAt(subsystems, 'storage'), 'risk');
  if (storageRisk?.level === 'critical') {
    rows.push({
      id: 'storage-risk',
      title: 'Storage health critical',
      subtitle: `Risk score ${String(storageRisk.score ?? '')}`,
      keywords: 'smart disk storage health',
      data: { navActionId },
    });
  }
  return rows;
}

export {
  isRecord,
  recordAt,
  asRecordArray,
  textOf,
  finiteNumber,
};
