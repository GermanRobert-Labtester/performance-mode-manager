// Monitors unexpected side effects after an action.

import type { KernelInterface } from '../testing/kernel-interface.js';

const PSI_RESOURCES = ['cpu', 'memory', 'io'] as const;
type PsiResource = (typeof PSI_RESOURCES)[number];
type PsiSnapshot = Record<PsiResource, number | null>;

export interface WatchdogBaseline {
  dmesgLen: number;
  journalLen: number;
  psi: PsiSnapshot | null;
  timestamp: number;
}

export interface SideEffectEvent {
  source: 'dmesg' | 'journal' | 'psi';
  actionId: string;
  at: number;
  line?: string;
  resource?: PsiResource;
  before?: number;
  after?: number;
}

export interface SideEffectNotice {
  actionId: string;
  message: string;
  events: SideEffectEvent[];
  timeline: Array<{ at: number; detail: string }>;
}

export interface SideEffectWatchdogOptions {
  kernel: KernelInterface;
  windowSec?: number;
  pollMs?: number;
}

export interface WatchOptions {
  windowSec?: number;
  onSideEffect?: (notice: SideEffectNotice) => void;
  baseline?: WatchdogBaseline | null;
}

export class SideEffectWatchdog {
  declare kernel: KernelInterface;
  declare windowSec: number;
  declare pollMs: number;
  declare _timers: Map<string, Promise<SideEffectEvent[]>>;

  constructor({ kernel, windowSec = 30, pollMs = 2_000 }: SideEffectWatchdogOptions) {
    this.kernel = kernel;
    this.windowSec = windowSec;
    this.pollMs = pollMs;
    this._timers = new Map();
  }

  async baseline(): Promise<WatchdogBaseline> {
    return {
      dmesgLen: (await this.#readDmesg()).length,
      journalLen: (await this.#readJournal()).length,
      psi: await this.#readPsi(),
      timestamp: Date.now(),
    };
  }

  watch(
    actionId: string,
    { windowSec, onSideEffect, baseline }: WatchOptions = {},
  ): Promise<SideEffectEvent[]> {
    const seconds = windowSec ?? this.windowSec;
    const startedAt = Date.now();
    const promise = this.#runWatch(actionId, seconds, startedAt, onSideEffect, baseline)
      .finally(() => this._timers.delete(actionId));
    this._timers.set(actionId, promise);
    return promise;
  }

  async #collectPollEvents(
    actionId: string,
    base: WatchdogBaseline,
  ): Promise<SideEffectEvent[]> {
    const current = {
      dmesg: await this.#readDmesg(),
      journal: await this.#readJournal(),
      psi: await this.#readPsi(),
    };
    const events: SideEffectEvent[] = [];
    for (const line of current.dmesg.slice(base.dmesgLen)) {
      if (/error|fail|oops|panic|oom|out of memory|segfault|bug:/i.test(line)) {
        events.push({ source: 'dmesg', line, actionId, at: Date.now() });
      }
    }
    for (const line of current.journal.slice(base.journalLen)) {
      if (/error|failed|segfault/i.test(line)) {
        events.push({ source: 'journal', line, actionId, at: Date.now() });
      }
    }
    if (base.psi) {
      for (const resource of PSI_RESOURCES) {
        const before = base.psi[resource];
        const after = current.psi[resource];
        if (before != null && after != null && after - before > 15) {
          events.push({ source: 'psi', resource, before, after, actionId, at: Date.now() });
        }
      }
    }
    return events;
  }

  async #runWatch(
    actionId: string,
    seconds: number,
    startedAt: number,
    onSideEffect: WatchOptions['onSideEffect'],
    baseline: WatchOptions['baseline'],
  ): Promise<SideEffectEvent[]> {
    const base = baseline ?? (await this.baseline());
    const deadline = startedAt + seconds * 1_000;
    while (Date.now() < deadline) {
      const events = await this.#collectPollEvents(actionId, base);
      if (events.length && onSideEffect) {
        onSideEffect({
          actionId,
          message: 'Possible side effect detected',
          events: [...events],
          timeline: events.map((event) => ({
            at: event.at,
            detail: event.line ?? `${event.resource} ${event.before}→${event.after}`,
          })),
        });
        return events;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, this.pollMs));
    }
    return [];
  }

  cancel(actionId: string): void {
    this._timers.delete(actionId);
  }

  async #readDmesg(): Promise<string[]> {
    if (Array.isArray(this.kernel.dmesg)) return [...this.kernel.dmesg];
    try {
      const { stdout } = await this.kernel.runCommand('dmesg', ['--ctime', '--level=err,warn']);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  async #readJournal(): Promise<string[]> {
    if (Array.isArray(this.kernel.journal)) return [...this.kernel.journal];
    try {
      const { stdout } = await this.kernel.runCommand('journalctl', [
        '-p',
        'err',
        '-n',
        '50',
        '--no-pager',
      ]);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  async #readPsi(): Promise<PsiSnapshot> {
    const output: PsiSnapshot = { cpu: null, memory: null, io: null };
    for (const resource of PSI_RESOURCES) {
      try {
        const raw = await this.kernel.readFile(`/proc/pressure/${resource}`);
        const match = /some avg10=([\d.]+)/.exec(raw);
        output[resource] = match?.[1] ? Number(match[1]) : null;
      } catch {
        output[resource] = null;
      }
    }
    return output;
  }
}

export default SideEffectWatchdog;
