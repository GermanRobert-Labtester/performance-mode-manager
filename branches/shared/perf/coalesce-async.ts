// Coalesce rapid async calls into one trailing execution with the latest args.

type Timer = ReturnType<typeof setTimeout>;

interface Deferred<Value> {
  promise: Promise<Value>;
  resolve(value: Value | PromiseLike<Value>): void;
  reject(reason?: unknown): void;
}

function deferred<Value>(): Deferred<Value> {
  let resolve: Deferred<Value>['resolve'] | undefined;
  let reject: Deferred<Value>['reject'] | undefined;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  if (!resolve || !reject) throw new Error('Promise executor did not initialize deferred callbacks');
  return { promise, resolve, reject };
}

/** Coalesce rapid calls into one trailing execution with the latest args. */
export function coalesceAsync<This, Args extends unknown[], Value>(
  fn: (this: This, ...args: Args) => Value | PromiseLike<Value>,
  { waitMs = 16 }: { waitMs?: number } = {},
): (this: This, ...args: Args) => Promise<Value> {
  let timer: Timer | null = null;
  let pending: Args | null = null;
  let pendingReceiver: { value: This } | null = null;
  let inflight: Promise<void> | null = null;
  // One shared promise per coalescing window. Earlier versions created a new
  // promise per call and cancelled the previous call's timer, which left every
  // superseded caller's promise permanently unsettled.
  let waiting: Deferred<Value> | null = null;
  const run = () => {
    timer = null;
    const settled = waiting;
    const a = pending;
    const receiver = pendingReceiver;
    waiting = null;
    pending = null;
    pendingReceiver = null;
    if (!settled || !a || !receiver) return;
    inflight = Promise.resolve()
      .then(() => fn.apply(receiver.value, a))
      .then(settled.resolve, settled.reject)
      .finally(() => {
        inflight = null;
        if (pending && waiting) {
          timer = setTimeout(run, waitMs);
          timer.unref?.();
        }
      });
  };

  return function coalesced(this: This, ...args: Args): Promise<Value> {
    pending = args;
    pendingReceiver = { value: this };
    if (!waiting) waiting = deferred<Value>();
    const caller = waiting.promise;
    if (inflight) return caller;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, waitMs);
    timer.unref?.();
    return caller;
  };
}
