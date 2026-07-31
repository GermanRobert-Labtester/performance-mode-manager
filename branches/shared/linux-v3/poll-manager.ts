// Coalesced async polling with per-subsystem intervals.
import type { DataBus } from './data-bus.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';

type PollFunction = () => Promise<unknown>;
interface PollSpec { readonly fn: PollFunction; readonly intervalMs: number }
interface PollEntry {
  readonly subsystem: string;
  readonly timestamp: number;
  readonly result: unknown;
  readonly error?: string;
}

export class PollManager {
  readonly bus: DataBus | null;

  constructor({ bus = null }: { readonly bus?: DataBus | null } = {}) {
    this.#intervals = new Map();
    this.#inflight = new Map();
    this.#timers = new Map();
    this.#last = new Map();
    this.bus = bus;
  }

  #intervals: Map<string, PollSpec>;
  #inflight: Map<string, Promise<PollEntry>>;
  #timers: Map<string, NodeJS.Timeout>;
  #last: Map<string, PollEntry>;

  register(
    subsystem: unknown,
    fn: PollFunction,
    { intervalMs = 30_000, immediate = false }: { readonly intervalMs?: number; readonly immediate?: boolean } = {},
  ) {
    const key = String(subsystem);
    this.#intervals.set(key, { fn, intervalMs });
    if (immediate) this.poll(key).catch((error: unknown) => {
      logWarn(`PollManager immediate poll failed (${key}):`, sanitizeErrorMessage(error));
    });
    this.#schedule(key);
    return () => this.unregister(key);
  }

  unregister(subsystem: unknown) {
    const key = String(subsystem);
    const timer = this.#timers.get(key);
    if (timer) clearInterval(timer);
    this.#timers.delete(key);
    this.#intervals.delete(key);
    this.#inflight.delete(key);
    this.#last.delete(key);
  }

  #schedule(key: string) {
    const existing = this.#timers.get(key);
    if (existing) clearInterval(existing);
    const spec = this.#intervals.get(key);
    if (!spec) return;
    const timer = setInterval(() => {
      this.poll(key).catch((error: unknown) => {
        logWarn(`PollManager poll failed (${key}):`, sanitizeErrorMessage(error));
      });
    }, spec.intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.#timers.set(key, timer);
  }

  async poll(subsystem: unknown): Promise<PollEntry | null> {
    const key = String(subsystem);
    const spec = this.#intervals.get(key);
    if (!spec) return null;
    const active = this.#inflight.get(key);
    if (active) return active;
    const promise = (async () => {
      try {
        const result = await spec.fn();
        const entry = { subsystem: key, timestamp: Date.now(), result };
        this.#last.set(key, entry);
        this.bus?.emit(`poll:${key}`, entry);
        this.bus?.emit('poll', entry);
        return entry;
      } catch (error: unknown) {
        const message = sanitizeErrorMessage(error);
        const entry = { subsystem: key, timestamp: Date.now(), result: null, error: message };
        this.#last.set(key, entry);
        this.bus?.emit(`poll:${key}`, entry);
        this.bus?.emit('poll', entry);
        throw error;
      }
    })().finally(() => {
      this.#inflight.delete(key);
    });
    this.#inflight.set(key, promise);
    return promise;
  }

  async pollAll(): Promise<Array<PollEntry | null>> {
    const keys = [...this.#intervals.keys()];
    return Promise.all(keys.map(k => this.poll(k)));
  }

  last(subsystem: unknown): PollEntry | null {
    return this.#last.get(String(subsystem)) ?? null;
  }

  snapshot(): Record<string, PollEntry> {
    const out: Record<string, PollEntry> = {};
    for (const [key, entry] of this.#last) out[key] = entry;
    return out;
  }

  destroy(): void {
    for (const key of [...this.#timers.keys()]) this.unregister(key);
  }
}

export function createPollManager(options?: { readonly bus?: DataBus | null }): PollManager {
  return new PollManager(options);
}
