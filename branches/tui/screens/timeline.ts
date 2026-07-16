// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import readline from 'readline';
import monitor from '../../shared/monitoring/monitor-service.js';
import { kernelEvents } from '../../shared/monitoring/kernel-events-service.js';
import { MetricHistoryBuffer } from '../../shared/monitoring/metric-history.js';
import { correlateSpikes } from '../../shared/monitoring/timeline-correlation.js';
import { createTerminalInput } from '../monitor-input.js';
import {
  renderMetricRow, renderCorrelatedList, renderAvailabilityNotice,
} from '../monitor-timeline.js';

const TIMELINE_WINDOW_OPTIONS_MS = [5 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000];
const TIMELINE_RESOLUTION_OPTIONS_MS = [1000, 2000, 5000, 10000];
const TIMELINE_METRICS = ['cpu', 'ram', 'gpu', 'temp'];

function nextIn(list, current) {
  const idx = list.indexOf(current);
  return list[(idx + 1) % list.length];
}

export const showTimelineMixin = {
  async showTimeline() {
    const history = new MetricHistoryBuffer({
      windowMs: this.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0],
      resolutionMs: this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0],
    });
    let events = [];
    let availability = { available: true, source: null, reason: null };

    const fetchAll = async () => {
      try {
        history.recordSample(await monitor.getSystemStats());
      } catch {
        // keep last sample
      }
      try {
        await kernelEvents.refresh();
        availability = kernelEvents.getAvailability();
        events = kernelEvents.getRecentEvents({ windowMs: this.timelineWindowMs });
      } catch {
        availability = { available: false, source: null, reason: 'unknown' };
      }
    };

    const draw = () => {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}📈 Correlated Event Timeline${reset}`);
      console.log(
        `${dim}Window: ${(this.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0]) / 60000}min · Resolution: ${(this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0]) / 1000}s${reset}\n`
      );

      const notice = renderAvailabilityNotice(availability);
      if (notice) console.log(`${dim}${notice}${reset}\n`);

      if (!this.screenReaderMode) {
        for (const metric of TIMELINE_METRICS) {
          console.log(renderMetricRow(metric, history.getSeries(metric), { theme: this.theme }));
        }
        console.log('');
      }

      const spikes = TIMELINE_METRICS.flatMap(metric => history.detectSpikes(metric));
      const correlated = correlateSpikes(spikes, events);
      console.log(`${bold}Spikes & nearby events${reset}`);
      renderCorrelatedList(correlated, { theme: this.theme }).forEach(line => console.log(line));

      console.log(`\n${dim}Commands: w window · u resolution · r refresh · q/Esc back${reset}`);
    };

    await fetchAll();
    draw();

    let redrawTimer = setInterval(async () => {
      await fetchAll();
      draw();
    }, this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0]);
    redrawTimer.unref?.();

    const terminalInput = createTerminalInput();
    let keepRunning = true;

    const handleInput = async ({ keys }) => {
      for (const key of keys) {
        const str = key.str ?? '';
        const name = key.name;
        if (str === 'q' || name === 'escape' || (key.ctrl && name === 'ctrl-c')) {
          keepRunning = false;
          return;
        }
        if (str === 'r') {
          await fetchAll();
        } else if (str === 'w') {
          this.timelineWindowMs = nextIn(TIMELINE_WINDOW_OPTIONS_MS, this.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0]);
          history.setWindow({ windowMs: this.timelineWindowMs, resolutionMs: this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0] });
          await this.saveConfig?.();
        } else if (str === 'u') {
          this.timelineResolutionMs = nextIn(TIMELINE_RESOLUTION_OPTIONS_MS, this.timelineResolutionMs ?? TIMELINE_RESOLUTION_OPTIONS_MS[0]);
          history.setWindow({ windowMs: this.timelineWindowMs ?? TIMELINE_WINDOW_OPTIONS_MS[0], resolutionMs: this.timelineResolutionMs });
          clearInterval(redrawTimer);
          redrawTimer = setInterval(async () => { await fetchAll(); draw(); }, this.timelineResolutionMs);
          redrawTimer.unref?.();
          await this.saveConfig?.();
        } else {
          continue;
        }
        draw();
      }
    };

    const onData = async (chunk) => {
      if (!keepRunning || this.hasShutDown) return;
      try {
        await handleInput(terminalInput.feed(chunk));
      } catch (error) {
        console.warn('Timeline input handling failed:', error?.message || error);
      }
    };

    this.rl.close();
    const wasRaw = process.stdin.isRaw;
    const wasPaused = process.stdin.isPaused();
    process.stdin.setRawMode(true);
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
        if (process.stdin.isTTY) process.stdin.setRawMode(wasRaw);
      } catch {
        // stdin may already be closed
      }
      if (wasPaused) process.stdin.pause();
    }

    this.rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  },
};