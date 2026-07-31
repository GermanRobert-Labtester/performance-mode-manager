import { commandAvailable, execFileAsync } from '../exec.js';
import {
  parseDockerPsLine,
  parseDockerStatsLine,
  rankContainersForPause,
  type DockerProcessRow,
  type DockerStatsRow,
} from './docker-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';

export class DockerService {
  private async listContainers(): Promise<{ ok: true; containers: DockerProcessRow[] } | { ok: false; reason: string }> {
    try {
      const { stdout } = await execFileAsync('docker', ['ps', '-a', '--format', '{{.ID}}\t{{.Image}}\t{{.Command}}\t{{.CreatedAt}}\t{{.Status}}\t{{.Ports}}\t{{.Names}}'], { timeout: 15_000 });
      const containers = stdout.split('\n').map(line => {
        const parts = line.split('\t');
        return parseDockerPsLine(parts.join('  '));
      }).filter((row): row is DockerProcessRow => row !== null);
      return { ok: true, containers };
    } catch (error) {
      return { ok: false, reason: sanitizeErrorMessage(error) };
    }
  }

  private async listStats(): Promise<DockerStatsRow[]> {
    try {
      const { stdout } = await execFileAsync('docker', ['stats', '--no-stream', '--format', '{{.ID}}\t{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}\t{{.BlockIO}}'], { timeout: 20_000 });
      return stdout.split('\n').map(line => {
        const parts = line.split('\t');
        return parseDockerStatsLine(parts.join('  '));
      }).filter((row): row is DockerStatsRow => row !== null);
    } catch {
      // stats may fail if no running containers
      return [];
    }
  }

  async getSnapshot({ workload = 'gaming' }: { workload?: string } = {}) {
    const timestamp = Date.now();
    if (!await commandAvailable('docker')) {
      return { timestamp, available: false, reason: 'docker not installed' };
    }

    const listed = await this.listContainers();
    if (!listed.ok) {
      return {
        timestamp,
        available: false,
        reason: 'reason' in listed ? listed.reason : 'docker list failed',
      };
    }

    const stats = await this.listStats();
    const merged = listed.containers.map(c => {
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

  async pauseContainer(containerId: unknown) {
    if (typeof containerId !== 'string' || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
      return { success: false, error: 'Invalid container id' };
    }
    try {
      await execFileAsync('docker', ['pause', containerId], { timeout: 15_000 });
      return { success: true, containerId };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }

  async unpauseContainer(containerId: unknown) {
    if (typeof containerId !== 'string' || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
      return { success: false, error: 'Invalid container id' };
    }
    try {
      await execFileAsync('docker', ['unpause', containerId], { timeout: 15_000 });
      return { success: true, containerId };
    } catch (error) {
      return { success: false, error: sanitizeErrorMessage(error) };
    }
  }
}

export default new DockerService();
