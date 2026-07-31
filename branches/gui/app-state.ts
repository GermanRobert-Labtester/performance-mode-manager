// Small observable store for application data. Preferences remain owned by
// their focused managers, while shared runtime state has one mutation path.
import { safeJsonParseObject, safeJsonStringify } from '../shared/safe-json.js';
import { warn as logWarn } from './log.js';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface AppStateOptions<S extends object> {
  storage?: StorageLike | null;
  persistKey?: string;
  persist?: readonly (keyof S)[];
  persistDebounceMs?: number;
}

interface Subscription<S extends object> {
  notify(state: Readonly<S>): void;
}

export type StateUpdate<S extends object> =
  | Partial<S>
  | ((state: Readonly<S>) => Partial<S> | null | undefined);

export class AppState<S extends object> {
  private readonly storage: StorageLike | null;
  private readonly persistKey: string;
  private readonly persist: Set<keyof S>;
  private readonly listeners = new Set<Subscription<S>>();
  private batchDepth = 0;
  private pending = false;
  private destroyed = false;
  private readonly persistDebounceMs: number;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private state: Readonly<S>;

  constructor(initialState: S, {
    storage = globalThis.localStorage,
    persistKey = 'appState',
    persist = [],
    // 0 = synchronous writes (default, deterministic for tests). GUI can pass
    // a small positive value to coalesce rapid preference churn.
    persistDebounceMs = 0
  }: AppStateOptions<S> = {}) {
    this.storage = storage;
    this.persistKey = persistKey;
    this.persist = new Set(persist);
    this.persistDebounceMs = persistDebounceMs;
    this.state = Object.freeze(Object.assign({}, initialState, this.loadPersisted()));
  }

  private loadPersisted(): Record<string, unknown> {
    try {
      const raw = this.storage?.getItem?.(this.persistKey);
      const saved = safeJsonParseObject(raw, {}, { label: this.persistKey });
      if (!saved) return {};
      return Object.fromEntries([...this.persist]
        .filter(key => Object.hasOwn(saved, String(key)))
        .map(key => [String(key), saved[String(key)]]));
    } catch (error: unknown) {
      // Corrupt storage must not crash the UI — log and fall back to defaults.
      logWarn('AppState persisted load failed:', error);
      return {};
    }
  }

  get(): Readonly<S> { return this.state; }

  set(update: StateUpdate<S>): Readonly<S> {
    if (this.destroyed) return this.state;
    const patch = typeof update === 'function' ? update(this.state) : update;
    if (!patch || typeof patch !== 'object') return this.state;
    const next = Object.assign({}, this.state, patch);
    if (Object.entries(patch).every(([key, value]) => Object.is(value, Reflect.get(this.state, key)))) {
      return this.state;
    }
    this.state = Object.freeze(next);
    this.schedulePersist();
    if (this.batchDepth) this.pending = true;
    else this.emit();
    return this.state;
  }

  batch(callback: () => void): void {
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

  subscribe<T>(
    selector: (state: Readonly<S>) => T,
    listener: (value: T, previous: T, state: Readonly<S>) => void,
    equality: (left: T, right: T) => boolean = Object.is,
  ): () => void {
    if (this.destroyed) {
      return () => {};
    }
    let value = selector(this.state);
    const subscription: Subscription<S> = {
      notify: state => {
        const nextValue = selector(state);
        if (equality(nextValue, value)) return;
        const previous = value;
        value = nextValue;
        listener(nextValue, previous, state);
      },
    };
    this.listeners.add(subscription);
    return () => {
      this.listeners.delete(subscription);
    };
  }

  // Drop every subscriber — call from component/window teardown so long-lived
  // sessions cannot retain render closures through orphaned subscriptions.
  clearSubscriptions(): void {
    this.listeners.clear();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearSubscriptions();
    if (this.persistTimer != null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.flushPersist();
  }

  private emit(): void {
    if (this.destroyed) return;
    // Snapshot so a listener that unsubscribes mid-emit cannot skip others.
    for (const subscription of [...this.listeners]) {
      if (!this.listeners.has(subscription)) continue;
      try {
        subscription.notify(this.state);
      } catch (error) {
        logWarn('AppState subscriber failed:', error);
      }
    }
  }

  private schedulePersist(): void {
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

  flushPersist(): void {
    if (!this.storage || this.persist.size === 0) return;
    const saved = Object.fromEntries(
      [...this.persist].map(key => [String(key), Reflect.get(this.state, key)]),
    );
    const payload = safeJsonStringify(saved, undefined);
    if (payload == null) return;
    try {
      this.storage.setItem(this.persistKey, payload);
    } catch (error) {
      // Quota or private mode — preferences are optional.
      logWarn('AppState persist failed:', error instanceof Error ? error.message : error);
    }
  }

  // Back-compat alias used by older call sites.
  savePersisted(): void {
    this.flushPersist();
  }
}
