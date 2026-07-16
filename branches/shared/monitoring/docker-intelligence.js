// Docker container resource parsing and gaming/compile priority hints.

export function parseDockerPsLine(line) {
  const cols = String(line ?? '').trim().split(/\s{2,}/);
  if (cols.length < 4) return null;
  const [id, image, command, , status, , names] = cols;
  if (!id || id === 'CONTAINER ID') return null;
  return {
    id: id.slice(0, 12),
    image,
    command,
    status,
    names: names ?? command,
    running: /up/i.test(status ?? ''),
  };
}

export function parseDockerStatsLine(line) {
  const cols = String(line ?? '').trim().split(/\s{2,}/);
  if (cols.length < 4 || cols[0] === 'CONTAINER ID') return null;
  const [id, name, cpuPerc, memUsage, memPerc, netIo, blockIo] = cols;
  const cpu = Number.parseFloat((cpuPerc ?? '0').replace('%', ''));
  const mem = Number.parseFloat((memPerc ?? '0').replace('%', ''));
  return {
    id: id?.slice(0, 12),
    name,
    cpuPercent: Number.isFinite(cpu) ? cpu : 0,
    memPercent: Number.isFinite(mem) ? mem : 0,
    memUsage,
    netIo,
    blockIo,
  };
}

export function rankContainersForPause(containers = []) {
  const lowPriority = /dev|test|ci|buildkit|registry|monitoring|sidecar/i;
  return containers
    .filter(c => c.running)
    .map(c => ({
      ...c,
      pauseCandidate: lowPriority.test(c.names ?? c.image ?? ''),
      score: (c.cpuPercent ?? 0) + (c.memPercent ?? 0) * 0.5,
    }))
    .sort((a, b) => b.score - a.score);
}