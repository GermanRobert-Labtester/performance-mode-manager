// Correlated event timeline TUI screen (fully typed — DEAD-01).
import { createTerminalInput, type KeyEvent } from '../monitor-input.js';
import {
  createTimelineState,
  fetchTimeline,
  drawTimeline,
  handleTimelineKeys,
  TIMELINE_RESOLUTION_OPTIONS_MS,
  type TimelineHost,
} from './timeline-session.js';

export type { TimelineHost };

export interface TimelineMixin {
  showTimeline(): Promise<void>;
}

export const showTimelineMixin: TimelineMixin & ThisType<TimelineHost & {
  detachRlForRawSession(): void;
  attachRl(): void;
  delay(ms: number): Promise<void>;
}> = {
  async showTimeline() {
    const state = createTimelineState(this);
    await fetchTimeline(this, state);
    drawTimeline(this, state);

    let redrawTimer: ReturnType<typeof setInterval> = setInterval(async () => {
      await fetchTimeline(this, state);
      drawTimeline(this, state);
    }, this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0]);
    redrawTimer.unref?.();

    const terminalInput = createTerminalInput();
    let keepRunning = true;

    const restartTimer = (ms: number) => {
      clearInterval(redrawTimer);
      redrawTimer = setInterval(async () => {
        await fetchTimeline(this, state);
        drawTimeline(this, state);
      }, ms);
      redrawTimer.unref?.();
    };

    const onData = async (chunk: string | Buffer): Promise<void> => {
      if (!keepRunning || this.hasShutDown) return;
      try {
        const { keys } = terminalInput.feed(chunk) as { keys: KeyEvent[] };
        await handleTimelineKeys(
          { host: this, state, setKeepRunning: (v) => { keepRunning = v; }, restartTimer },
          keys,
        );
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn('Timeline input handling failed:', message);
      }
    };

    this.detachRlForRawSession();
    const wasRaw = process.stdin.isRaw;
    const wasPaused = process.stdin.isPaused();
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.on('data', onData);

    try {
      while (keepRunning && !this.hasShutDown) {
        await this.delay(60);
      }
    } finally {
      keepRunning = false;
      clearInterval(redrawTimer);
      terminalInput.reset();
      process.stdin.removeListener('data', onData);
      try {
        if (process.stdin.isTTY) process.stdin.setRawMode?.(wasRaw);
      } catch {
        // stdin may already be closed
      }
      if (wasPaused) process.stdin.pause();
    }

    this.attachRl();
  },
};
