// System monitor raw-mode session: setup, input loop, teardown.
import monitor from '../../shared/monitoring/monitor-service.js';
import { warn as logWarn } from '../../shared/log.js';
import { MONITOR_FIELD_IDS } from '../../shared/monitor-config.js';
import {
  enableMouse, disableMouse, createTerminalInput,
} from '../monitor-input.js';
import { handleMonitorInput } from './systemmonitor-input.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

type SessionState = {
  stats: unknown;
  fetchPromise: Promise<void> | null;
  redrawTimer: ReturnType<typeof setInterval> | null;
  redrawInFlight: boolean;
  keepRunning: boolean;
  paletteOnExit: boolean;
};

async function fetchStats(host: Host, state: SessionState): Promise<void> {
  if (!MONITOR_FIELD_IDS.some(id => host.monitorFields[id])) return;
  if (state.fetchPromise) return state.fetchPromise;
  state.fetchPromise = (async () => {
    try {
      state.stats = await monitor.getExtendedStats();
    } catch {
      // A failed sample should not tear the monitor down; keep the last one.
    } finally {
      state.fetchPromise = null;
    }
  })();
  return state.fetchPromise;
}

function startRedrawTimer(host: Host, state: SessionState): void {
  if (state.redrawTimer) clearInterval(state.redrawTimer);
  state.redrawTimer = null;
  if (!host.monitorAutoRedraw) return;
  state.redrawTimer = setInterval(async () => {
    if (state.redrawInFlight) return;
    state.redrawInFlight = true;
    try {
      await fetchStats(host, state);
      host.drawMonitorScreen(state.stats);
    } finally {
      state.redrawInFlight = false;
    }
  }, host.monitorRefreshRateMs);
  state.redrawTimer?.unref?.();
}

function enterRawMode(): { wasRaw: boolean; wasPaused: boolean } {
  const wasRaw = process.stdin.isRaw;
  const wasPaused = process.stdin.isPaused();
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    enableMouse();
  }
  process.stdin.resume();
  return { wasRaw, wasPaused };
}

function leaveRawMode(wasRaw: boolean, wasPaused: boolean): void {
  disableMouse();
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(wasRaw);
  } catch {
    // stdin may already be closed
  }
  if (wasPaused) process.stdin.pause();
}

export async function runSystemMonitorSession(host: Host): Promise<void> {
  host.onMonitorScreen = true;
  host.monitorScrollOffset = 0;
  host.monitorMaxScroll = 0;

  const state: SessionState = {
    stats: null,
    fetchPromise: null,
    redrawTimer: null,
    redrawInFlight: false,
    keepRunning: true,
    paletteOnExit: false,
  };

  await fetchStats(host, state);
  host.drawMonitorScreen(state.stats);
  startRedrawTimer(host, state);

  host.detachRlForRawSession();
  const { wasRaw, wasPaused } = enterRawMode();
  const terminalInput = createTerminalInput();

  const applyFieldToggle = async (id: string) => {
    host.monitorFields[id] = !host.monitorFields[id];
    await fetchStats(host, state);
    await host.saveConfig();
  };

  const onData = async (chunk: Buffer | string) => {
    if (!state.keepRunning || host.hasShutDown) return;
    try {
      const result = await handleMonitorInput(
        host,
        terminalInput.feed(chunk),
        state.stats,
        () => startRedrawTimer(host, state),
        applyFieldToggle,
      );
      if (!result.keepRunning) {
        state.keepRunning = false;
        if (result.paletteOnExit) state.paletteOnExit = true;
      }
    } catch (error: unknown) {
      logWarn('Monitor input handling failed:', (error as Error)?.message || error);
    }
  };

  process.stdin.on('data', onData);

  try {
    while (state.keepRunning && !host.hasShutDown) {
      await host.delay(60);
    }
  } finally {
    host.onMonitorScreen = false;
    state.keepRunning = false;
    if (state.redrawTimer) {
      clearInterval(state.redrawTimer);
      state.redrawTimer = null;
    }
    terminalInput.reset();
    process.stdin.removeListener('data', onData);
    leaveRawMode(wasRaw, wasPaused);
  }

  host.attachRl();
  if (state.paletteOnExit && !host.hasShutDown) await host.openPalette();
}
