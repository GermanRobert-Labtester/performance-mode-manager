// BLOAT-01: TUI stats poll + live redraw (extracted from tui-app).
import monitor from '../../shared/monitoring/monitor-service.js';
import { recovery } from '../../shared/error-recovery.js';

export const STATS_INTERVAL_MS = 2000;
export const LIVE_REDRAW_INTERVAL_MS = 1500;

export const tuiStatsMixin = {
  startStatsLoop() {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.statsPollStartedAt = 0;
    this.statsPollInFlight = false;
    this.statsTimer = setInterval(() => {
      this.pollStats().catch(error => {
        this.lastStatsError = error?.cause?.message || error?.message || String(error);
      });
    }, STATS_INTERVAL_MS);
    // Don't let the poller hold the event loop open at exit.
    this.statsTimer.unref?.();
  },

  async pollStats() {
    if (this.hasShutDown || !this.running) return;
    // The header stats are only visible at the main menu; screens sample their
    // own data. Skipping the poll inside submenus saves a /proc + exec sweep
    // every 2 s during long sessions in the monitor or a tuning screen.
    if (!this.atMenuPrompt) return;
    if (this.statsPollInFlight) {
      if (this.statsPollStartedAt && Date.now() - this.statsPollStartedAt > STATS_INTERVAL_MS * 2) {
        this.statsPollInFlight = false;
      } else {
        return;
      }
    }
    this.statsPollInFlight = true;
    this.statsPollStartedAt = Date.now();
    try {
      this.stats = await recovery.run('tui-stats', () => monitor.getSystemStats(), { retries: 1, timeoutMs: 4000 });
      this.lastStatsError = null;
    } catch (e) {
      // Preserve the last good sample and make the degraded state visible.
      this.lastStatsError = e.cause?.message || e.message;
    } finally {
      this.statsPollInFlight = false;
      this.statsPollStartedAt = 0;
    }
  },

  applyLiveRedrawState() {
    if (this.liveRedrawTimer) {
      clearInterval(this.liveRedrawTimer);
      this.liveRedrawTimer = null;
    }
    if (!this.liveRedraw || this.screenReaderMode) return;
    this.liveRedrawTimer = setInterval(() => this.redrawIfIdle(), LIVE_REDRAW_INTERVAL_MS);
    this.liveRedrawTimer.unref?.();
  },

  // Only redraw while sitting at the top-level menu prompt — redrawing mid
  // submenu (e.g. custom mode's checklist) would blow away in-progress input.
  redrawIfIdle() {
    if (!this.running || !this.atMenuPrompt) return;
    this.clear();
    this.printHeader();
    this.printStats();
    this.printMenu();
    // Restore the prompt and any half-typed input readline is holding.
    process.stdout.write(this.lastPrompt + (this.rl?.line ?? ''));
  }

};
