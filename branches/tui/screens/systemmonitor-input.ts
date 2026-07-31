// Input handling for the System Monitor raw-mode session.
import { hitTest } from '../monitor-input.js';
import { handleScrollKey, handleToggleKey } from './systemmonitor-input-keys.js';

export type Host = {
  processView: string;
  monitorLayout: string;
  monitorFocusIndex: number;
  monitorScrollOffset: number;
  monitorMaxScroll: number;
  monitorAutoRedraw: boolean;
  monitorStyleId: string;
  monitorLegend: string;
  monitorBold: boolean;
  monitorUnderline: boolean;
  monitorPrecision: number;
  monitorRefreshRateMs: number;
  monitorFields: Record<string, boolean>;
  clickTargets: unknown[];
  saveConfig(): Promise<void>;
  setMonitorStyle(id: string): void;
  drawMonitorScreen(stats: unknown): void;
  yankToClipboard(text: string): void;
  monitorClipboardText(stats: unknown): string;
};

async function handleClicks(host: Host, clicks: Array<{ row: number; col: number }>, stats: unknown): Promise<boolean> {
  if (clicks.length === 0) return false;
  const actions = clicks
    .map(click => hitTest(host.clickTargets as never, click))
    .filter(Boolean) as Array<{ type?: string; id?: string }>;
  let changed = false;
  for (const action of actions) {
    if (action.type === 'processView' && action.id !== host.processView) {
      host.processView = action.id!;
      changed = true;
    }
  }
  if (!changed) return false;
  await host.saveConfig();
  host.drawMonitorScreen(stats);
  return true;
}

type Key = { str?: string; name?: string; ctrl?: boolean };

export type MonitorInputResult = {
  keepRunning: boolean;
  paletteOnExit: boolean;
};

const KEEP: MonitorInputResult = { keepRunning: true, paletteOnExit: false };

function exitResult(key: Key): MonitorInputResult | null {
  const str = key.str ?? '';
  const name = key.name;
  if (str === 'q' || name === 'escape' || (key.ctrl && name === 'ctrl-c')) {
    return { keepRunning: false, paletteOnExit: false };
  }
  if (name === 'ctrl-k') return { keepRunning: false, paletteOnExit: true };
  return null;
}

type MonitorInputOpts = {
  host: Host;
  input: { clicks: Array<{ row: number; col: number }>; keys: Key[] };
  stats: unknown;
  startTimer: () => void;
  applyFieldToggle: (id: string) => Promise<void>;
};

async function handleOneKey(opts: MonitorInputOpts, key: Key): Promise<MonitorInputResult | null> {
  const { host, stats, startTimer, applyFieldToggle } = opts;
  const str = key.str ?? '';
  const name = key.name;
  const exit = exitResult(key);
  if (exit) return exit;
  if (str === 'y') {
    host.yankToClipboard(host.monitorClipboardText(stats));
    host.drawMonitorScreen(stats);
    return KEEP;
  }
  if (handleScrollKey(host, str, name) || await handleToggleKey(host, str, startTimer, applyFieldToggle)) {
    host.drawMonitorScreen(stats);
    return KEEP;
  }
  return null;
}

export async function handleMonitorInput(
  host: Host,
  input: { clicks: Array<{ row: number; col: number }>; keys: Key[] },
  stats: unknown,
  startTimer: () => void,
  applyFieldToggle: (id: string) => Promise<void>,
): Promise<MonitorInputResult> {
  if (await handleClicks(host, input.clicks, stats)) return KEEP;
  const opts: MonitorInputOpts = { host, input, stats, startTimer, applyFieldToggle };
  for (const key of input.keys) {
    const result = await handleOneKey(opts, key);
    if (result) return result;
  }
  return KEEP;
}
