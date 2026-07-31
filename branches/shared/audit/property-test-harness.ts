// Lightweight typed property-based test harness (proptest-style, no extra deps).

/**
 * Generate random integers in [min, max] inclusive.
 */
export type Rng = () => number;

export function genInt(rng: Rng, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Simple mulberry32 PRNG for deterministic seeds.
 */
export function createRng(seed: number = 1): Rng {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shrink an integer toward zero while property fails.
 */
export function shrinkInt(value: number, predicate: (candidate: number) => boolean): number {
  let current = value;
  while (current !== 0) {
    const next = current > 0 ? Math.floor(current / 2) : Math.ceil(current / 2);
    if (predicate(next)) break;
    current = next;
    if (Math.abs(current) <= 1) {
      if (!predicate(0)) return 0;
      break;
    }
  }
  return current;
}

/**
 * Run a property over random inputs.
 * The generic options contract below preserves the generator/property input
 * relationship without widening either callback.
 */
export interface PropertyOptions<T> {
  readonly name: string;
  readonly generator: (rng: Rng) => T;
  readonly property: (input: T) => boolean | Promise<boolean>;
  readonly iterations?: number;
  readonly seed?: number;
  readonly shrink?: (input: T, stillFails?: (candidate: T) => boolean) => T;
}

function stillFailsSync<T>(
  property: PropertyOptions<T>['property'],
  candidate: T,
): boolean {
  try {
    const r = property(candidate);
    return r === true || (r && typeof (r as PromiseLike<boolean>).then === 'function' ? false : Boolean(r));
  } catch {
    return false;
  }
}

function failResult<T>(
  name: string,
  iterations: number,
  input: T,
  minimised: T,
  error?: string,
) {
  return {
    passed: false as const,
    name,
    iterations,
    counterexample: input,
    minimised,
    ...(error !== undefined ? { error } : {}),
  };
}

export async function checkProperty<T>({
  name,
  generator,
  property,
  iterations = 100,
  seed = 1,
  shrink,
}: PropertyOptions<T>) {
  const rng = createRng(seed);
  for (let i = 0; i < iterations; i++) {
    const input = generator(rng);
    let ok: boolean;
    try {
      ok = await property(input);
    } catch (error) {
      return failResult(
        name,
        i + 1,
        input,
        shrink ? shrink(input) : input,
        error instanceof Error ? error.message : String(error),
      );
    }
    if (!ok) {
      const minimised = shrink
        ? shrink(input, v => stillFailsSync(property, v))
        : input;
      return failResult(name, i + 1, input, minimised);
    }
  }
  return { passed: true, name, iterations, seed };
}

/** Built-in system-action invariants for property tests. */
export const SYSTEM_ACTION_INVARIANTS = Object.freeze({
  swappinessInRange: (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100,
  eppAllowed: (value: unknown): value is string => typeof value === 'string' && [
    'performance', 'balance_performance', 'balance_power', 'power',
  ].includes(value),
  neverSilentPrivilege: (meta: Readonly<{ userConfirmed?: boolean; autoApplied?: boolean; logged?: boolean }> | null | undefined) =>
    meta?.userConfirmed === true || meta?.autoApplied === false || meta?.logged === true,
});

export { checkSwappinessInvariant } from './swappiness-invariant.js';
import { checkSwappinessInvariant } from './swappiness-invariant.js';

export default {
  checkProperty,
  createRng,
  genInt,
  shrinkInt,
  SYSTEM_ACTION_INVARIANTS,
  checkSwappinessInvariant,
};
