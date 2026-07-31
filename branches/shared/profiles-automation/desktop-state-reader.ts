// Desktop session signals: idle, screen lock, presentation, network.

import { execFileAsync } from '../exec.js';
import type { NetworkState, ScreenState } from './condition-types.js';

const IDLE_FALLBACK_SEC = 0;

function parseKeyValueBlock(text: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const idx = line.indexOf('=');
    if (idx < 0) continue;
    out[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return out;
}

export class DesktopStateReader {
  readonly sessionId: string | null;
  lastIdleSeconds: number;
  lastScreenState: ScreenState;
  lastNetworkState: NetworkState;
  lastPresentation: boolean;

  constructor({ sessionId = process.env.XDG_SESSION_ID ?? null }: { readonly sessionId?: string | null } = {}) {
    this.sessionId = sessionId;
    this.lastIdleSeconds = IDLE_FALLBACK_SEC;
    this.lastScreenState = 'on';
    this.lastNetworkState = 'offline';
    this.lastPresentation = false;
  }

  async readIdleSeconds(): Promise<number> {
    if (!this.sessionId) return this.lastIdleSeconds;
    try {
      const { stdout } = await execFileAsync('loginctl', [
        'show-session', this.sessionId, '-p', 'IdleSinceHint', '-p', 'IdleHint',
      ], { timeout: 3000 });
      const props = parseKeyValueBlock(stdout);
      if (props.IdleHint === 'yes') {
        const since = props.IdleSinceHint;
        if (since && since !== '0' && since !== 'n/a') {
          const ms = Date.parse(since);
          if (Number.isFinite(ms)) {
            this.lastIdleSeconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
            return this.lastIdleSeconds;
          }
        }
        this.lastIdleSeconds = Math.max(this.lastIdleSeconds, 60);
        return this.lastIdleSeconds;
      }
      this.lastIdleSeconds = 0;
      return 0;
    } catch {
      return this.lastIdleSeconds;
    }
  }

  async readScreenState(): Promise<ScreenState> {
    if (!this.sessionId) return this.lastScreenState;
    try {
      const { stdout } = await execFileAsync('loginctl', [
        'show-session', this.sessionId, '-p', 'LockedHint', '-p', 'Active', '-p', 'Remote',
      ], { timeout: 3000 });
      const props = parseKeyValueBlock(stdout);
      if (props.LockedHint === 'yes') {
        this.lastScreenState = 'locked';
        return 'locked';
      }
      if (props.Active === 'no') {
        this.lastScreenState = 'off';
        return 'off';
      }
      this.lastScreenState = 'on';
      return 'on';
    } catch {
      return this.lastScreenState;
    }
  }

  async readPresentationMode(): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync('gdbus', [
        'call', '--session', '--dest', 'org.freedesktop.portal.Desktop',
        '--object-path', '/org/freedesktop/portal/desktop',
        '--method', 'org.freedesktop.portal.Settings.Read',
        'org.gnome.desktop.wm.preferences', 'present-windows',
      ], { timeout: 2500 });
      const on = /true/i.test(stdout);
      this.lastPresentation = on;
      return on;
    } catch {
      return this.lastPresentation;
    }
  }

  private classifyNetwork(lines: readonly string[]): NetworkState {
    let wifi = false;
    let ethernet = false;
    let metered = false;
    let connected = false;
    for (const line of lines) {
      const [type, state, , meteredFlag] = line.split(':');
      if (state !== 'connected') continue;
      connected = true;
      if (type === 'wifi') wifi = true;
      if (type === 'ethernet') ethernet = true;
      if (meteredFlag === 'yes') metered = true;
    }
    if (!connected) return 'offline';
    if (metered) return 'metered';
    if (ethernet) return 'ethernet';
    if (wifi) return 'wifi';
    return 'offline';
  }

  async readNetworkState(): Promise<NetworkState> {
    try {
      const { stdout } = await execFileAsync('nmcli', [
        '-t', '-f', 'TYPE,STATE,CONNECTION,METERED', 'device', 'status',
      ], { timeout: 3000 });
      const lines = stdout.trim().split('\n').filter(Boolean);
      const state = this.classifyNetwork(lines);
      this.lastNetworkState = state;
      return state;
    } catch {
      return this.lastNetworkState;
    }
  }

  async read(): Promise<{
    readonly idleSeconds: number;
    readonly screenState: ScreenState;
    readonly networkState: NetworkState;
    readonly presentation: boolean;
  }> {
    const [idleSeconds, screenState, presentation, networkState] = await Promise.all([
      this.readIdleSeconds(),
      this.readScreenState(),
      this.readPresentationMode(),
      this.readNetworkState(),
    ]);
    const resolvedScreen = presentation ? 'presentation' : screenState;
    return {
      idleSeconds,
      screenState: resolvedScreen,
      networkState,
      presentation,
    };
  }
}

export default new DesktopStateReader();
