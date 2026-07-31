// Built-in swappiness range property for the lightweight harness.
import { checkProperty, genInt, SYSTEM_ACTION_INVARIANTS } from './property-test-harness.js';

export async function checkSwappinessInvariant({ seed = 42, iterations = 50 }: {
  readonly seed?: number;
  readonly iterations?: number;
} = {}) {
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
