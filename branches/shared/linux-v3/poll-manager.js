// Coalesced async polling with per-subsystem intervals.

export class PollManager {
  constructor({ bus = null } = {}) {
    this.#intervals = new Map();
    this.#inflight = new Map();
    this.#timers = new Map();
    this.#last = new Map();
    this.bus = bus;
  }

  #intervals;
  #inflight;
  #timers;
  #last;

  register(subsystem, fn, { intervalMs = 30_000, immediate = false } = {}) {
    const key = String(subsystem);
    this.#intervals.set(key, { fn, intervalMs });
    if (immediate) this.poll(key).catch(() => {});
    this.#schedule(key);
    return () => this.unregister(key);
  }

  unregister(subsystem) {
    const key = String(subsystem);
    const timer = this.#timers.get(key);
    if (timer) clearInterval(timer);
    this.#timers.delete(key);
    this.#intervals.delete(key);
    this.#inflight.delete(key);
    this.#last.delete(key);
  }

  #schedule(key) {
    const existing = this.#timers.get(key);
    if (existing) clearInterval(existing);
    const spec = this.#intervals.get(key);
    if (!spec) return;
    const timer = setInterval(() => {
      this.poll(key).catch(() => {});
    }, spec.intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.#timers.set(key, timer);
  }

  async poll(subsystem) {
    const key = String(subsystem);
    const spec = this.#intervals.get(key);
    if (!spec) return null;
    if (this.#inflight.has(key)) return this.#inflight.get(key);
    const promise = (async () => {
      const result = await spec.fn();
      const entry = { subsystem: key, timestamp: Date.now(), result };
      this.#last.set(key, entry);
      this.bus?.emit(`poll:${key}`, entry);
      this.bus?.emit('poll', entry);
      return entry;
    })().finally(() => {
      this.#inflight.delete(key);
    });
    this.#inflight.set(key, promise);
    return promise;
  }

  async pollAll() {
    const keys = [...this.#intervals.keys()];
    return Promise.all(keys.map(k => this.poll(k)));
  }

  last(subsystem) {
    return this.#last.get(String(subsystem)) ?? null;
  }

  snapshot() {
    const out = {};
    for (const [key, entry] of this.#last) out[key] = entry;
    return out;
  }

  destroy() {
    for (const key of [...this.#timers.keys()]) this.unregister(key);
  }
}

export function createPollManager(options) {
  return new PollManager(options);
}