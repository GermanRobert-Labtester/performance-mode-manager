// BLOAT-01: stats polling + header bar updates, extracted from gui-renderer.
import { recovery } from '../../shared/error-recovery.js';
import { error as logError } from '../log.js';
import { parseSystemStats, type SystemStats } from '../renderer-contracts.js';
import type { RendererApi } from '../renderer-api.js';

export const STATS_POLL_INTERVAL_MS = 2000;

export function setBar(selector: string, percent: number): void {
  const el = document.querySelector<HTMLElement>(selector);
  const value = Math.min(100, Math.max(0, percent));
  if (el) {
    const width = `${value}%`;
    if (el.style.width !== width) el.style.width = width;
    const progress = el.closest('[role="progressbar"]');
    const ariaValue = String(Math.round(value));
    if (progress?.getAttribute('aria-valuenow') !== ariaValue) progress?.setAttribute('aria-valuenow', ariaValue);
  }
}

export function setText(selector: string, text: string): void {
  const el = document.querySelector(selector);
  if (el && el.textContent !== text) el.textContent = text;
}

export function updateStatsDisplay(stats: SystemStats): void {
  const { cpu, ram, gpu, power, temp } = stats;
  setBar('.cpu-bar', cpu);
  setText('.cpu-value', `${cpu.toFixed(0)}%`);
  setBar('.ram-bar', ram);
  setText('.ram-value', `${ram.toFixed(0)}%`);
  setBar('.gpu-bar', gpu);
  setText('.gpu-value', `${gpu.toFixed(0)}%`);
  setText('.power-value', power > 0 ? `${power.toFixed(1)}W` : 'n/a');
  setText('.temp-value', temp > 0 ? `${temp.toFixed(0)}°C` : 'n/a');
}

export interface PollingHost {
  readonly api: RendererApi;
  refreshMonitor(): Promise<unknown> | unknown;
  refreshTimeline(): Promise<unknown> | unknown;
  destroy(): void;
  readonly timeline: { recordStats(stats: SystemStats): void };
}

/** Owns the 2s system-stats poll and page-lifetime teardown. */
export class GuiPollingCoordinator {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  private startedAt = 0;
  private tornDown = false;
  private readonly host: PollingHost;
  private readonly onVisibility: () => void;
  private readonly onTeardown: () => void;

  constructor(host: PollingHost) {
    this.host = host;
    this.onVisibility = (): void => {
      if (!document.hidden && !this.tornDown) {
        void this.pollStats().catch(error => logError('Visibility poll failed:', error));
      }
    };
    this.onTeardown = (): void => { this.teardown(); };
  }

  start(): void {
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onTeardown);
    window.addEventListener('beforeunload', this.onTeardown);
    void this.pollStats().catch(error => logError('Initial stats poll failed:', error));
    this.intervalId = setInterval(() => {
      void this.pollStats().catch(error => logError('Interval stats poll failed:', error));
    }, STATS_POLL_INTERVAL_MS);
  }

  async pollStats(): Promise<void> {
    if (this.tornDown || document.hidden) return;
    if (this.inFlight) {
      if (this.startedAt && Date.now() - this.startedAt > STATS_POLL_INTERVAL_MS * 2) {
        this.inFlight = false;
      } else {
        return;
      }
    }
    this.inFlight = true;
    this.startedAt = Date.now();
    try {
      try {
        const stats = parseSystemStats(await recovery.run(
          'system-stats',
          () => this.host.api.getSystemStats(),
          { retries: 1, timeoutMs: 4000 },
        ));
        updateStatsDisplay(stats);
        this.host.timeline.recordStats(stats);
      } catch (e) {
        logError('Failed to refresh system stats:', e);
      }
      if (!this.tornDown && document.getElementById('monitor')?.classList.contains('active')) {
        try {
          await this.host.refreshMonitor();
        } catch (e) {
          logError('Failed to refresh monitor panel:', e);
        }
      }
      if (!this.tornDown && document.getElementById('timeline')?.classList.contains('active')) {
        try {
          await this.host.refreshTimeline();
        } catch (e) {
          logError('Failed to refresh timeline panel:', e);
        }
      }
    } catch (e) {
      logError('Stats poll failed:', e);
    } finally {
      this.inFlight = false;
      this.startedAt = 0;
    }
  }

  teardown(): void {
    if (this.tornDown) return;
    this.tornDown = true;
    if (this.intervalId != null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onTeardown);
    window.removeEventListener('beforeunload', this.onTeardown);
    this.host.destroy();
  }
}
