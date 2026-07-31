// Typed property-based invariant tests for validators and verification engine.

import { asSchedulerTunableValue, asPid, asCgroupLimits } from '../ipc-validate.js';
import { evaluatePostcondition } from '../verification/verification-runner.js';
import { MockKernelInterface } from '../testing/kernel-interface.js';

export function propertySysctlValidationAlwaysReturns(_key: string, val: unknown): boolean {
  const result = asSchedulerTunableValue(val);
  return result === null || (Number.isFinite(result) && result >= 0);
}

export function propertyPidValidationNeverAcceptsInvalid(pid: unknown): boolean {
  const result = asPid(pid);
  if (result == null) return true;
  return Number.isInteger(result) && result >= 1;
}

export function propertyCgroupLimitsBounded(limits: unknown): boolean {
  const result = asCgroupLimits(limits);
  if (!result) return true;
  if (result.cpuCores != null && (result.cpuCores < 0.1 || result.cpuCores > 64)) return false;
  if (result.memoryMb != null && (result.memoryMb < 64 || result.memoryMb > 1_048_576)) return false;
  return true;
}

export async function propertyVerificationNeverThrows(
  cond: Parameters<typeof evaluatePostcondition>[0],
  kernelFixture: ConstructorParameters<typeof MockKernelInterface>[0],
): Promise<boolean> {
  const kernel = new MockKernelInterface(kernelFixture);
  try {
    await evaluatePostcondition(cond, { kernel, params: {}, preSnapshot: { capturedAt: Date.now(), values: {} } });
    return true;
  } catch {
    return false;
  }
}

export function runPropertyBatch(iterations: number = 200) {
  const failures: Array<Readonly<Record<string, unknown>>> = [];
  for (let i = 0; i < iterations; i += 1) {
    const val = (Math.random() - 0.5) * 1e9;
    if (!propertySysctlValidationAlwaysReturns('sched_latency_ns', val)) {
      failures.push({ prop: 'sysctl', val });
    }
    const pid = Math.floor(Math.random() * 200) - 50;
    if (!propertyPidValidationNeverAcceptsInvalid(pid)) failures.push({ prop: 'pid', pid });
    const limits = { cpuCores: Math.random() * 100, memoryMb: Math.random() * 2e6 };
    if (!propertyCgroupLimitsBounded(limits)) failures.push({ prop: 'cgroup', limits });
  }
  return { iterations, failures, passed: failures.length === 0 };
}

export default { runPropertyBatch, propertySysctlValidationAlwaysReturns };
