// Multipath/iSCSI path health matrix.

export interface MultipathPath {
  dev: string;
  hctl: string;
  dmStatus: string;
  pathStatus: string;
  type: string;
}

export interface MultipathMap {
  map: string;
  vendor: string;
  status: string;
  paths: MultipathPath[];
}

export function parseMultipathLl(text: unknown): MultipathMap[] {
  const paths: MultipathMap[] = [];
  let current: MultipathMap | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const dm = /^(\S+)\s+\((\S+)\)\s+dm-\d+\s+(\S+)/.exec(line);
    if (dm?.[1] && dm[2] && dm[3]) {
      current = { map: dm[1], vendor: dm[2], status: dm[3], paths: [] };
      paths.push(current);
      continue;
    }
    const path = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line);
    if (!path || !current) continue;
    const [dev, hctl, dmStatus, pathStatus, type] = path.slice(1, 6);
    const hasIdentity = Boolean(dev && hctl);
    const hasStatus = Boolean(dmStatus && pathStatus && type);
    if (!hasIdentity || !hasStatus) continue;
    current.paths.push({ dev, hctl, dmStatus, pathStatus, type });
  }
  return paths;
}

export function assessPathRedundancy(maps: readonly MultipathMap[] = []) {
  const warnings: Array<{ map: string; level: 'critical'; message: string; activePaths: number }> = [];
  for (const item of maps) {
    const active = item.paths.filter((entry) => entry.pathStatus === 'active' || entry.dmStatus === 'active');
    if (active.length < 2) {
      warnings.push({
        map: item.map,
        level: 'critical',
        message: 'Single-path condition — redundancy degraded',
        activePaths: active.length,
      });
    }
  }
  return { maps: maps.length, warnings, healthy: warnings.length === 0 };
}

export function parseIscsiSession(text: unknown) {
  const sessions: Array<{ sid: string; portal: string; target: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\d+):\s+(\S+)\s+(\S+)/.exec(line);
    if (m?.[1] && m[2] && m[3]) sessions.push({ sid: m[1], portal: m[2], target: m[3] });
  }
  return sessions;
}
