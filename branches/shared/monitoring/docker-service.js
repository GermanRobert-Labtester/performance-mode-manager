import { execFileAsync } from '../exec.js';
import { parseDockerPsLine, parseDockerStatsLine, rankContainersForPause } from './docker-intelligence.js';

async function commandAvailable(binary) {
  try {
    await execFileAsync('which', [binary], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export class DockerService {
  async getSnapshot({ workload = 'gaming' } = {}) {
    const timestamp = Date.now();
    if (!await commandAvailable('docker')) {
      return { timestamp, available: false, reason: 'docker not installed' };
    }

    let containers = [];
    let stats = [];
    try {
      const { stdout } = await execFileAsync('docker', ['ps', '-a', '--format', '{{.ID}}\t{{.Image}}\t{{.Command}}\t{{.CreatedAt}}\t{{.Status}}\t{{.Ports}}\t{{.Names}}'], { timeout: 15_000 });
      containers = stdout.split('\n').map(line => {
        const parts = line.split('\t');
        return parseDockerPsLine(parts.join('  '));
      }).filter(Boolean);
    } catch (error) {
      return { timestamp, available: false, reason: error?.message ?? 'docker ps failed' };
    }

    try {
      const { stdout } = await execFileAsync('docker', ['stats', '--no-stream', '--format', '{{.ID}}\t{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}\t{{.BlockIO}}'], { timeout: 20_000 });
      stats = stdout.split('\n').map(line => {
        const parts = line.split('\t');
        return parseDockerStatsLine(parts.join('  '));
      }).filter(Boolean);
    } catch {
      // stats may fail if no running containers
    }

    const merged = containers.map(c => {
      const st = stats.find(s => s.id === c.id || (s.name && c.names?.includes(s.name)));
      return { ...c, ...st };
    });

    return {
      timestamp,
      available: true,
      containers: merged,
      running: merged.filter(c => c.running),
      pauseCandidates: rankContainersForPause(merged).filter(c => c.pauseCandidate).slice(0, 5),
      workload,
    };
  }

  async pauseContainer(containerId) {
    if (!containerId || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
      return { success: false, error: 'Invalid container id' };
    }
    try {
      await execFileAsync('docker', ['pause', containerId], { timeout: 15_000 });
      return { success: true, containerId };
    } catch (error) {
      return { success: false, error: error?.message ?? String(error) };
    }
  }

  async unpauseContainer(containerId) {
    if (!containerId || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
      return { success: false, error: 'Invalid container id' };
    }
    try {
      await execFileAsync('docker', ['unpause', containerId], { timeout: 15_000 });
      return { success: true, containerId };
    } catch (error) {
      return { success: false, error: error?.message ?? String(error) };
    }
  }
}

export default new DockerService();