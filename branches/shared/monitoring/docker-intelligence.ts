// Docker container resource parsing and gaming/compile priority hints.

export interface DockerProcessRow {
  id: string;
  image: string;
  command: string;
  status: string;
  names: string;
  running: boolean;
}

export interface DockerStatsRow {
  id: string;
  name: string;
  cpuPercent: number;
  memPercent: number;
  memUsage: string;
  netIo: string;
  blockIo: string;
}

export type DockerContainerRow = DockerProcessRow & Partial<DockerStatsRow>;

export function parseDockerPsLine(line: unknown): DockerProcessRow | null {
  const cols = String(line ?? '').trim().split(/\s{2,}/);
  if (cols.length < 4) return null;
  const [id, image, command, , status, , names] = cols;
  if (!id || id === 'CONTAINER ID') return null;
  return {
    id: id.slice(0, 12),
    image: image ?? '',
    command: command ?? '',
    status: status ?? '',
    names: names ?? command ?? '',
    running: /up/i.test(status ?? ''),
  };
}

export function parseDockerStatsLine(line: unknown): DockerStatsRow | null {
  const cols = String(line ?? '').trim().split(/\s{2,}/);
  if (cols.length < 4 || cols[0] === 'CONTAINER ID') return null;
  const [id, name, cpuPerc, memUsage, memPerc, netIo, blockIo] = cols;
  const cpu = Number.parseFloat((cpuPerc ?? '0').replace('%', ''));
  const mem = Number.parseFloat((memPerc ?? '0').replace('%', ''));
  return {
    id: id?.slice(0, 12) ?? '',
    name: name ?? '',
    cpuPercent: Number.isFinite(cpu) ? cpu : 0,
    memPercent: Number.isFinite(mem) ? mem : 0,
    memUsage: memUsage ?? '',
    netIo: netIo ?? '',
    blockIo: blockIo ?? '',
  };
}

export function rankContainersForPause(containers: readonly DockerContainerRow[] = []) {
  const lowPriority = /dev|test|ci|buildkit|registry|monitoring|sidecar/i;
  return containers
    .filter((container) => container.running)
    .map((container) => ({
      ...container,
      pauseCandidate: lowPriority.test(container.names ?? container.image ?? ''),
      score: (container.cpuPercent ?? 0) + (container.memPercent ?? 0) * 0.5,
    }))
    .sort((a, b) => b.score - a.score);
}
