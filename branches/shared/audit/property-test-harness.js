// Lightweight property-based test harness (proptest-style, no extra deps).

/**
 * Generate random integers in [min, max] inclusive.
 */
export function genInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Simple mulberry32 PRNG for deterministic seeds.
 */
export function createRng(seed = 1) {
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
export function shrinkInt(value, predicate) {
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
 * @param {object} opts
 * @param {string} opts.name
 * @param {(rng: () => number) => any} opts.generator
 * @param {(input: any) => boolean | Promise<boolean>} opts.property — true = holds
 * @param {number} [opts.iterations=100]
 * @param {number} [opts.seed=1]
 * @param {(input: any) => any} [opts.shrink]
 */
export async function checkProperty({
  name,
  generator,
  property,
  iterations = 100,
  seed = 1,
  shrink,
} = {}) {
  const rng = createRng(seed);
  for (let i = 0; i < iterations; i++) {
    const input = generator(rng);
    let ok;
    try {
      ok = await property(input);
    } catch (error) {
      return {
        passed: false,
        name,
        iterations: i + 1,
        counterexample: input,
        minimised: shrink ? shrink(input) : input,
        error: error?.message ?? String(error),
      };
    }
    if (!ok) {
      const minimised = shrink
        ? shrink(input, v => {
          try {
            const r = property(v);
            return r === true || (r && typeof r.then === 'function' ? false : Boolean(r));
          } catch {
            return false;
          }
        })
        : input;
      return {
        passed: false,
        name,
        iterations: i + 1,
        counterexample: input,
        minimised,
      };
    }
  }
  return { passed: true, name, iterations, seed };
}

/** Built-in system-action invariants for property tests. */
export const SYSTEM_ACTION_INVARIANTS = Object.freeze({
  swappinessInRange: value => Number.isInteger(value) && value >= 0 && value <= 100,
  eppAllowed: value => [
    'performance', 'balance_performance', 'balance_power', 'power',
  ].includes(value),
  neverSilentPrivilege: meta => meta?.userConfirmed === true || meta?.autoApplied === false || meta?.logged === true,
});

export async function checkSwappinessInvariant({ seed = 42, iterations = 50 } = {}) {
  return checkProperty({
    name: 'swappiness_in_range',
    seed,
    iterations,
    generator: rng => genInt(rng, -50, 200),
    property: v => {
      if (v < 0 || v > 100) return !SYSTEM_ACTION_INVARIANTS.swappinessInRange(v);
      return SYSTEM_ACTION_INVARIANTS.swappinessInRange(v);
    },
    shrink: (v, stillFails) => {
      // shrink invalid values toward boundary
      if (v < 0) {
        let c = v;
        while (c < -1 && stillFails?.(c + 1)) c += 1;
        return c;
      }
      if (v > 100) {
        let c = v;
        while (c > 101 && stillFails?.(c - 1)) c -= 1;
        return c;
      }
      return v;
    },
  });
}

export default {
  checkProperty,
  createRng,
  genInt,
  shrinkInt,
  SYSTEM_ACTION_INVARIANTS,
  checkSwappinessInvariant,
};
