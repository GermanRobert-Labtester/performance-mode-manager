// Unified platform health orchestrator: I2C, compositor, Docker, RPM, storage, Electron.
import monitor from './monitor-service.js';
import i2cHealth from './i2c-health-service.js';
import dockerService from './docker-service.js';
import rpmHealth from './rpm-health-service.js';
import storageCleanup from './storage-cleanup-service.js';
import { kernelEvents } from './kernel-events-service.js';
import {
  matchLogPatterns,
  rankRemediationSuggestions,
  type KernelLogHit,
} from './log-pattern-analyzer.js';
import { analyzeCompositorHealth } from './kwin-compositor-intelligence.js';
import { analyzeElectronHealth } from './electron-telemetry-intelligence.js';

export class PlatformHealthService {
  async getSnapshot(options: { workload?: string; windowMs?: number } = {}) {
    const timestamp = Date.now();
    const wayland = Boolean(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland');

    const [i2c, docker, rpm, storage, processes] = await Promise.all([
      i2cHealth.getSnapshot().catch(() => ({ analysis: { totalTimeouts: 0 } })),
      dockerService.getSnapshot({ workload: options.workload }).catch(() => ({ available: false })),
      rpmHealth.getSnapshot().catch(() => ({ available: false })),
      storageCleanup.scan().catch(() => ({ plan: { items: [], totalMb: 0 } })),
      monitor.getProcesses().catch(() => []),
    ]);

    let logPatterns: KernelLogHit[] = [];
    let compositor = analyzeCompositorHealth({ events: [], wayland });
    try {
      await kernelEvents.refresh();
      const events = kernelEvents.getRecentEvents({ windowMs: options.windowMs ?? 30 * 60 * 1000 });
      logPatterns = rankRemediationSuggestions(matchLogPatterns(events));
      compositor = analyzeCompositorHealth({
        events,
        wayland,
      });
    } catch {
      // journal unavailable
    }

    const electron = analyzeElectronHealth({
      processes: Array.isArray(processes) ? processes : [],
      compositorLag: compositor.lagCount ?? 0,
    });

    return {
      timestamp,
      i2c,
      compositor,
      docker,
      rpm,
      storage,
      electron,
      logPatterns: logPatterns.slice(0, 15),
      remediationSuggestions: logPatterns.filter(p => p.recommendedFix).slice(0, 8),
    };
  }
}

export default new PlatformHealthService();
