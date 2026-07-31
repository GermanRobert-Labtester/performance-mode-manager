import { sanitizeErrorMessage } from './safe-error.js';

const TRANSIENT_CODES = new Set([
  'EAGAIN', 'EBUSY', 'ECONNRESET', 'EIO', 'EMFILE', 'ENFILE', 'ETIMEDOUT',
  'ECONNREFUSED', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
]);

const PERMANENT_CODES = new Set([
  'EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'EISDIR', 'EINVAL', 'ENOSYS', 'EROFS',
]);

export interface RecoveryErrorOptions {
  readonly cause?: unknown;
  readonly attempts?: number;
  readonly key?: string;
  readonly code?: string;
}

export class RecoveryError extends Error {
  readonly attempts?: number;
  readonly key?: string;
  readonly code?: string;
  readonly safeMessage: string;

  constructor(message: string, { cause, attempts, key, code }: RecoveryErrorOptions = {}) {
    super(message, cause !== undefined ? { cause: cause as Error } : undefined);
    this.name = 'RecoveryError';
    this.attempts = attempts;
    this.key = key;
    const causeCode = typeof cause === 'object' && cause !== null && 'code' in cause
      ? String((cause as { code?: unknown }).code ?? '')
      : undefined;
    this.code = code || causeCode || undefined;
    // Sanitized summary safe for UI/logging without home paths or raw dumps.
    this.safeMessage = sanitizeErrorMessage(cause || message);
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message?: unknown }).message ?? '');
  }
  return String(error ?? '');
}

export function isPermanentError(error: unknown): boolean {
  if (!error) return false;
  const code = errorCode(error);
  if (code && PERMANENT_CODES.has(code)) return true;
  return /permission denied|not allowed|invalid|not found|enoent|eacces|eperm/i
    .test(errorMessage(error));
}

export function isTransientError(error: unknown): boolean {
  if (!error) return false;
  if (isPermanentError(error)) return false;
  const code = errorCode(error);
  if (code && TRANSIENT_CODES.has(code)) return true;
  return /temporar|timeout|timed out|busy|unavailable|try again|ipc|eagain/i
    .test(errorMessage(error));
}

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export interface RecoveryManagerOptions {
  readonly retries?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly timeoutMs?: number;
  readonly circuitThreshold?: number;
  readonly circuitCooldownMs?: number;
}

export interface RunOptions {
  readonly retries?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly timeoutMs?: number;
  readonly shouldRetry?: (error: unknown) => boolean;
  readonly onRetry?: (error: unknown, attempt: number) => void;
}

interface FailureState {
  count: number;
  error: unknown;
  openUntil: number;
}

interface KeyMetrics {
  attempts: number;
  successes: number;
  failures: number;
  retries: number;
  circuitOpens?: number;
}

type MetricField = 'attempts' | 'successes' | 'failures' | 'retries' | 'circuitOpens';

export class RecoveryManager {
  defaults: { retries: number; baseDelayMs: number; maxDelayMs: number; timeoutMs: number };
  circuitThreshold: number;
  circuitCooldownMs: number;
  failures: Map<string, FailureState>;
  activeTasks: Map<string, Promise<unknown>>;
  metrics: {
    attempts: number;
    successes: number;
    failures: number;
    retries: number;
    circuitOpens: number;
    byKey: Map<string, KeyMetrics>;
  };

  constructor({
    retries = 2,
    baseDelayMs = 80,
    maxDelayMs = 2000,
    timeoutMs = 8000,
    circuitThreshold = 5,
    circuitCooldownMs = 15000,
  }: RecoveryManagerOptions = {}) {
    this.defaults = { retries, baseDelayMs, maxDelayMs, timeoutMs };
    this.circuitThreshold = circuitThreshold;
    this.circuitCooldownMs = circuitCooldownMs;
    // Per-key circuit state. Node is single-threaded, but concurrent awaiters
    // for the same key must serialize circuit updates to avoid lost counts.
    this.failures = new Map();
    this.activeTasks = new Map();
    this.metrics = {
      attempts: 0,
      successes: 0,
      failures: 0,
      retries: 0,
      circuitOpens: 0,
      byKey: new Map(),
    };
  }

  record(key: string, field: MetricField, delta = 1): void {
    this.metrics[field] = (this.metrics[field] ?? 0) + delta;
    const row = this.metrics.byKey.get(key) ?? { attempts: 0, successes: 0, failures: 0, retries: 0 };
    row[field] = ((row[field] as number | undefined) ?? 0) + delta;
    this.metrics.byKey.set(key, row);
  }

  getMetrics(): {
    attempts: number;
    successes: number;
    failures: number;
    retries: number;
    circuitOpens: number;
    byKey: Record<string, KeyMetrics>;
  } {
    return {
      attempts: this.metrics.attempts,
      successes: this.metrics.successes,
      failures: this.metrics.failures,
      retries: this.metrics.retries,
      circuitOpens: this.metrics.circuitOpens,
      byKey: Object.fromEntries(this.metrics.byKey),
    };
  }

  backoffMs(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
    const raw = baseDelayMs * (2 ** attempt);
    return Math.min(maxDelayMs, raw);
  }

  // Run exclusive work per key, sharing the result if already in-flight.
  enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    if (!this.activeTasks) this.activeTasks = new Map();
    if (this.activeTasks.has(key)) {
      return this.activeTasks.get(key) as Promise<T>;
    }
    const run = (async () => {
      try {
        return await task();
      } finally {
        this.activeTasks.delete(key);
      }
    })();
    this.activeTasks.set(key, run);
    return run;
  }

  async run<T>(key: string, operation: () => T | Promise<T>, options: RunOptions = {}): Promise<T> {
    return this.enqueue(key, () => this.runExclusive(key, operation, options));
  }

  private assertCircuitClosed(key: string): void {
    const failure = this.failures.get(key);
    if (failure && failure.openUntil > Date.now()) {
      throw new RecoveryError(`${key} is temporarily unavailable`, {
        cause: failure.error,
        attempts: 0,
        key,
        code: 'ECIRCUITOPEN',
      });
    }
  }

  private recordFailure(key: string, lastError: unknown): void {
    const previous = this.failures.get(key);
    const count = (previous?.count ?? 0) + 1;
    const openUntil = count >= this.circuitThreshold ? Date.now() + this.circuitCooldownMs : 0;
    if (openUntil) this.record(key, 'circuitOpens');
    this.failures.set(key, { count, error: lastError, openUntil });
    this.record(key, 'failures');
  }

  private canRetryAttempt(
    error: unknown,
    attempt: number,
    retries: number,
    options: RunOptions,
  ): boolean {
    if (attempt >= retries || isPermanentError(error)) return false;
    return options.shouldRetry ? options.shouldRetry(error) : isTransientError(error);
  }

  async runExclusive<T>(
    key: string,
    operation: () => T | Promise<T>,
    options: RunOptions = {},
  ): Promise<T> {
    const settings = { ...this.defaults, ...options };
    const maxDelayMs = Number.isFinite(settings.maxDelayMs) ? settings.maxDelayMs : 2000;
    const baseDelayMs = Number.isFinite(settings.baseDelayMs) ? settings.baseDelayMs : 80;

    this.assertCircuitClosed(key);

    let lastError: unknown;
    let attempts = 0;
    for (let attempt = 0; attempt <= settings.retries; attempt += 1) {
      attempts += 1;
      this.record(key, 'attempts');
      try {
        const result = await this.withTimeout(operation, settings.timeoutMs, key);
        this.failures.delete(key);
        this.record(key, 'successes');
        return result;
      } catch (error) {
        lastError = error;
        if (!this.canRetryAttempt(error, attempt, settings.retries, options)) break;
        this.record(key, 'retries');
        options.onRetry?.(error, attempt + 1);
        await wait(this.backoffMs(attempt, baseDelayMs, maxDelayMs));
      }
    }

    this.recordFailure(key, lastError);
    throw new RecoveryError(`${key} failed: ${sanitizeErrorMessage(lastError)}`, {
      cause: lastError,
      attempts,
      key,
    });
  }

  async withTimeout<T>(
    operation: () => T | Promise<T>,
    timeoutMs: number,
    key: string,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const operationPromise = Promise.resolve().then(operation);
    try {
      return await Promise.race([
        operationPromise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const error = new Error(`${key} timed out after ${timeoutMs}ms`) as Error & { code?: string };
            error.code = 'ETIMEDOUT';
            reject(error);
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
      // If the timeout won the race, swallow a late rejection from the operation.
      operationPromise.catch(() => {});
    }
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.failures.clear();
      return;
    }
    this.failures.delete(key);
  }

  getCircuitState(key: string): { open: boolean; count: number; openUntil?: number } {
    const failure = this.failures.get(key);
    if (!failure) return { open: false, count: 0 };
    return {
      open: failure.openUntil > Date.now(),
      count: failure.count,
      openUntil: failure.openUntil,
    };
  }
}

// Default shared instance for app wiring. Tests and isolated components should
// construct their own RecoveryManager to avoid shared mutable circuit state.
export const recovery = new RecoveryManager();
