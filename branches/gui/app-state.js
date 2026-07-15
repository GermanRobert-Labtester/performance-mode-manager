// Small observable store for application data. Preferences remain owned by
// their focused managers, while shared runtime state has one mutation path.
import { safeJsonParseObject, safeJsonStringify } from '../shared/safe-json.js';
import { warn as logWarn } from './log.js';

export class AppState {
  constructor(initialState, {
    storage = globalThis.localStorage,
    persistKey = 'appState',
    persist = [],
    // 0 = synchronous writes (default, deterministic for tests). GUI can pass
    // a small positive value to coalesce rapid preference churn.
    persistDebounceMs = 0
  } = {}) {
    this.storage = storage;
    this.persistKey = persistKey;
    this.persist = new Set(persist);
    this.listeners = new Set();
    this.batchDepth = 0;
    this.pending = false;
    this.destroyed = false;
    this.persistDebounceMs = persistDebounceMs;
    this.persistTimer = null;
    this.state = Object.freeze({ ...initialState, ...this.loadPersisted() });
  }

  loadPersisted() {
    try {
      const raw = this.storage?.getItem?.(this.persistKey);
      const saved = safeJsonParseObject(raw, {}, { label: this.persistKey });
      return Object.fromEntries([...this.persist]
        .filter(key => Object.hasOwn(saved, key))
        .map(key => [key, saved[key]]));
    } catch {
      return {};
    }
  }

  get() { return this.state; }

  set(update) {
    if (this.destroyed) return this.state;
    const patch = typeof update === 'function' ? update(this.state) : update;
    if (!patch || typeof patch !== 'object') return this.state;
    const next = { ...this.state, ...patch };
    if (Object.keys(patch).every(key => Object.is(next[key], this.state[key]))) return this.state;
    this.state = Object.freeze(next);
    this.schedulePersist();
    if (this.batchDepth) this.pending = true;
    else this.emit();
    return this.state;
  }

  batch(callback) {
    if (this.destroyed) return;
    this.batchDepth += 1;
    try { callback(); } finally {
      this.batchDepth -= 1;
      if (!this.batchDepth && this.pending) {
        this.pending = false;
        this.emit();
      }
    }
  }

  subscribe(selector, listener, equality = Object.is) {
    if (this.destroyed || typeof selector !== 'function' || typeof listener !== 'function') {
      return () => {};
    }
    const subscription = { selector, listener, equality, value: selector(this.state) };
    this.listeners.add(subscription);
    return () => {
      this.listeners.delete(subscription);
    };
  }

  // Drop every subscriber — call from component/window teardown so long-lived
  // sessions cannot retain render closures through orphaned subscriptions.
  clearSubscriptions() {
    this.listeners.clear();
  }

  destroy() {
    this.destroyed = true;
    this.clearSubscriptions();
    if (this.persistTimer != null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.flushPersist();
  }

  emit() {
    if (this.destroyed) return;
    // Snapshot so a listener that unsubscribes mid-emit cannot skip others.
    for (const subscription of [...this.listeners]) {
      if (!this.listeners.has(subscription)) continue;
      try {
        const value = subscription.selector(this.state);
        if (subscription.equality(value, subscription.value)) continue;
        const previous = subscription.value;
        subscription.value = value;
        subscription.listener(value, previous, this.state);
      } catch (error) {
        logWarn('AppState subscriber failed:', error);
      }
    }
  }

  schedulePersist() {
    if (!this.storage || this.persist.size === 0 || this.destroyed) return;
    if (this.persistDebounceMs <= 0) {
      this.flushPersist();
      return;
    }
    if (this.persistTimer != null) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushPersist();
    }, this.persistDebounceMs);
    this.persistTimer.unref?.();
  }

  flushPersist() {
    if (!this.storage || this.persist.size === 0) return;
    const saved = Object.fromEntries([...this.persist].map(key => [key, this.state[key]]));
    const payload = safeJsonStringify(saved, null);
    if (payload == null) return;
    try {
      this.storage.setItem(this.persistKey, payload);
    } catch (error) {
      // Quota or private mode — preferences are optional.
      logWarn('AppState persist failed:', error?.message || error);
    }
  }

  // Back-compat alias used by older call sites.
  savePersisted() {
    this.flushPersist();
  }
}
