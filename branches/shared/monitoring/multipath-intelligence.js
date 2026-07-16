// Multipath/iSCSI path health matrix.

export function parseMultipathLl(text) {
  const paths = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const dm = /^(\S+)\s+\((\S+)\)\s+dm-\d+\s+(\S+)/.exec(line);
    if (dm) {
      current = { map: dm[1], vendor: dm[2], status: dm[3], paths: [] };
      paths.push(current);
      continue;
    }
    const path = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line);
    if (path && current) {
      current.paths.push({
        dev: path[1],
        hctl: path[2],
        dmStatus: path[3],
        pathStatus: path[4],
        type: path[5],
      });
    }
  }
  return paths;
}

export function assessPathRedundancy(maps = []) {
  const warnings = [];
  for (const m of maps) {
    const active = m.paths.filter(p => p.pathStatus === 'active' || p.dmStatus === 'active');
    if (active.length < 2) {
      warnings.push({
        map: m.map,
        level: 'critical',
        message: 'Single-path condition — redundancy degraded',
        activePaths: active.length,
      });
    }
  }
  return { maps: maps.length, warnings, healthy: warnings.length === 0 };
}

export function parseIscsiSession(text) {
  const sessions = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\d+):\s+(\S+)\s+(\S+)/.exec(line);
    if (m) sessions.push({ sid: m[1], portal: m[2], target: m[3] });
  }
  return sessions;
}