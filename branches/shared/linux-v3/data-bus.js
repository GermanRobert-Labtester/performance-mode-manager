// Simple in-process pub/sub event bus for linux-v3 collectors.

export class DataBus {
  constructor() {
    this.#handlers = new Map();
    this.#history = [];
    this.#maxHistory = 128;
  }

  #handlers;
  #history;
  #maxHistory;

  on(event, handler) {
    const key = String(event);
    if (!this.#handlers.has(key)) this.#handlers.set(key, new Set());
    this.#handlers.get(key).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this.#handlers.get(String(event));
    if (set) set.delete(handler);
  }

  emit(event, payload) {
    const key = String(event);
    const entry = { event: key, payload, timestamp: Date.now() };
    this.#history.push(entry);
    if (this.#history.length > this.#maxHistory) this.#history.shift();
    const handlers = this.#handlers.get(key);
    if (!handlers) return entry;
    for (const fn of handlers) {
      try {
        fn(payload, entry);
      } catch {
        /* subscriber errors must not break publishers */
      }
    }
    return entry;
  }

  recent({ event = null, limit = 20 } = {}) {
    let rows = this.#history;
    if (event) rows = rows.filter(r => r.event === String(event));
    return rows.slice(-limit);
  }

  clear() {
    this.#history.length = 0;
  }
}

export const linuxV3Bus = new DataBus();

export default linuxV3Bus;