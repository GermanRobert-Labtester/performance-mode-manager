import { sanitizeErrorMessage } from './safe-error.js';

const TRANSIENT_CODES = new Set([
  'EAGAIN', 'EBUSY', 'ECONNRESET', 'EIO', 'EMFILE', 'ENFILE', 'ETIMEDOUT',
  'ECONNREFUSED', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH'
]);

const PERMANENT_CODES = new Set([
  'EACCES', 'EPERM', 'ENOENT', 'ENOTDIR', 'EISDIR', 'EINVAL', 'ENOSYS', 'EROFS'
]);

export class RecoveryError extends Error {
  constructor(message, { cause, attempts, key, code } = {}) {
    super(message, { cause });
    this.name = 'RecoveryError';
    this.attempts = attempts;
    this.key = key;
    this.code = code || cause?.code;
    // Sanitized summary safe for UI/logging without home paths or raw dumps.
    this.safeMessage = sanitizeErrorMessage(cause || message);
  }
}

export function isPermanentError(error) {
  if (!error) return false;
  if (PERMANENT_CODES.has(error.code)) return true;
  return /permission denied|not allowed|invalid|not found|enoent|eacces|eperm/i
    .test(String(error.message ?? ''));
}

export function isTransientError(error) {
  if (!error) return false;
  if (isPermanentError(error)) return false;
  if (TRANSIENT_CODES.has(error.code)) return true;
  return /temporar|timeout|timed out|busy|unavailable|try again|ipc|eagain/i
    .test(String(error.message));
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export class RecoveryManager {
  constructor({
    retries = 2,
    baseDelayMs = 80,
    maxDelayMs = 2000,
    timeoutMs = 8000,
    circuitThreshold = 5,
    circuitCooldownMs = 15000
  } = {}) {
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
      byKey: new Map()
    };
  }

  record(key, field, delta = 1) {
    this.metrics[field] = (this.metrics[field] ?? 0) + delta;
    const row = this.metrics.byKey.get(key) ?? { attempts: 0, successes: 0, failures: 0, retries: 0 };
    row[field] = (row[field] ?? 0) + delta;
    this.metrics.byKey.set(key, row);
  }

  getMetrics() {
    return {
      attempts: this.metrics.attempts,
      successes: this.metrics.successes,
      failures: this.metrics.failures,
      retries: this.metrics.retries,
      circuitOpens: this.metrics.circuitOpens,
      byKey: Object.fromEntries(this.metrics.byKey)
    };
  }

  backoffMs(attempt, baseDelayMs, maxDelayMs) {
    const raw = baseDelayMs * (2 ** attempt);
    return Math.min(maxDelayMs, raw);
  }

  // Run exclusive work per key, sharing the result if already in-flight.
  enqueue(key, task) {
    if (!this.activeTasks) this.activeTasks = new Map();
    if (this.activeTasks.has(key)) {
      return this.activeTasks.get(key);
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

  async run(key, operation, options = {}) {
    return this.enqueue(key, () => this.runExclusive(key, operation, options));
  }

  async runExclusive(key, operation, options = {}) {
    const settings = { ...this.defaults, ...options };
    const maxDelayMs = Number.isFinite(settings.maxDelayMs) ? settings.maxDelayMs : 2000;
    const baseDelayMs = Number.isFinite(settings.baseDelayMs) ? settings.baseDelayMs : 80;

    const failure = this.failures.get(key);
    if (failure?.openUntil > Date.now()) {
      throw new RecoveryError(`${key} is temporarily unavailable`, {
        cause: failure.error,
        attempts: 0,
        key,
        code: 'ECIRCUITOPEN'
      });
    }

    let lastError;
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
        const canRetry = attempt < settings.retries
          && !isPermanentError(error)
          && (options.shouldRetry ? options.shouldRetry(error) : isTransientError(error));
        if (!canRetry) break;
        this.record(key, 'retries');
        options.onRetry?.(error, attempt + 1);
        await wait(this.backoffMs(attempt, baseDelayMs, maxDelayMs));
      }
    }

    const previous = this.failures.get(key);
    const count = (previous?.count ?? 0) + 1;
    const openUntil = count >= this.circuitThreshold ? Date.now() + this.circuitCooldownMs : 0;
    if (openUntil) this.record(key, 'circuitOpens');
    this.failures.set(key, {
      count,
      error: lastError,
      openUntil
    });
    this.record(key, 'failures');
    throw new RecoveryError(`${key} failed: ${sanitizeErrorMessage(lastError)}`, {
      cause: lastError,
      attempts,
      key
    });
  }

  async withTimeout(operation, timeoutMs, key) {
    let timer;
    const operationPromise = Promise.resolve().then(operation);
    try {
      return await Promise.race([
        operationPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            const error = new Error(`${key} timed out after ${timeoutMs}ms`);
            error.code = 'ETIMEDOUT';
            reject(error);
          }, timeoutMs);
          timer.unref?.();
        })
      ]);
    } finally {
      clearTimeout(timer);
      // If the timeout won the race, swallow a late rejection from the operation.
      operationPromise.catch(() => {});
    }
  }

  reset(key) {
    if (key === undefined) {
      this.failures.clear();
      return;
    }
    this.failures.delete(key);
  }

  getCircuitState(key) {
    const failure = this.failures.get(key);
    if (!failure) return { open: false, count: 0 };
    return {
      open: failure.openUntil > Date.now(),
      count: failure.count,
      openUntil: failure.openUntil
    };
  }
}

// Default shared instance for app wiring. Tests and isolated components should
// construct their own RecoveryManager to avoid shared mutable circuit state.
export const recovery = new RecoveryManager();
