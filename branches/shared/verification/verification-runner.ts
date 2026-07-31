// Post-action verification runner.

import type { KernelInterface } from '../testing/kernel-interface.js';
import type { PreActionSnapshot } from './pre-action-snapshot.js';
import type {
  Postcondition,
  VerificationParams,
  VerificationSpec,
} from './verification-contracts.js';

export const STATUS = Object.freeze({ PASS: 'pass', FAIL: 'fail', PARTIAL: 'partial' } as const);
export type VerificationStatus = (typeof STATUS)[keyof typeof STATUS];
export type VerificationBadge = 'verified' | 'partial' | 'unverified' | 'pending';

export interface VerificationContext {
  kernel: KernelInterface;
  params: VerificationParams;
  preSnapshot?: PreActionSnapshot | null;
  dmesgSince?: string[];
}

export interface PostconditionResult {
  status: VerificationStatus;
  message: string;
  hard?: boolean;
  error?: unknown;
}

export interface VerificationResult {
  passed: boolean;
  badge: VerificationBadge;
  results: Array<PostconditionResult & { kind: string; hard: boolean }>;
  hardFailures: number;
  softWarnings: number;
  summary?: string;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${label} is required`);
  return value;
}

async function evalSysctlEquals(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  const key = requiredString(condition.key ?? context.params.key, 'sysctl key');
  const expected = condition.expected ?? String(context.params.value ?? context.params.expected ?? '');
  const actual = await context.kernel.readSysctl(key);
  if (actual === expected) return { status: STATUS.PASS, message: `${key} = ${actual}` };
  return {
    status: condition.hard === false ? STATUS.PARTIAL : STATUS.FAIL,
    message: `${key}: expected ${expected}, got ${actual}`,
    hard: condition.hard !== false,
  };
}

async function evalFileContains(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  const filePath = requiredString(condition.path ?? context.params.path, 'file path');
  const text = await context.kernel.readFile(filePath);
  const needle = String(condition.expected ?? context.params.contains ?? '');
  if (text.includes(needle)) {
    return { status: STATUS.PASS, message: `${filePath} contains expected text` };
  }
  return { status: STATUS.FAIL, message: `${filePath} missing expected content`, hard: true };
}

async function evalServiceActive(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  const fallback = typeof context.params.name === 'string' ? `${context.params.name}.service` : undefined;
  const unit = requiredString(condition.unit ?? context.params.unit ?? fallback, 'service unit');
  const { stdout } = await context.kernel.runCommand('systemctl', ['is-active', unit]);
  const state = stdout.trim();
  const expected = condition.expected ?? 'active';
  if (state === expected) return { status: STATUS.PASS, message: `${unit} is ${state}` };
  return { status: STATUS.FAIL, message: `${unit} is ${state}, expected ${expected}`, hard: true };
}

function evalNoKernelError(
  condition: Postcondition,
  context: VerificationContext,
): PostconditionResult {
  const dmesg = context.dmesgSince ?? [];
  const pattern = condition.pattern ?? '';
  const hit = dmesg.some((line) => line.toLowerCase().includes(pattern.toLowerCase()));
  if (!hit) return { status: STATUS.PASS, message: `No kernel errors matching "${pattern}"` };
  return { status: STATUS.FAIL, message: `Kernel error matched "${pattern}"`, hard: true };
}

async function evalMetricWithin(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  const waitSec = condition.waitSec ?? 0;
  if (waitSec > 0) await sleep(waitSec * 1_000);
  const metric = condition.metric ?? '';
  const value = await readMetric(context.kernel, metric, context.preSnapshot);
  const max = condition.max ?? Infinity;
  if (value == null) return { status: STATUS.PARTIAL, message: `${metric} unavailable`, hard: false };
  if (value <= max) return { status: STATUS.PASS, message: `${metric} = ${value} (≤ ${max})` };
  return { status: STATUS.PARTIAL, message: `${metric} = ${value} exceeds ${max}`, hard: false };
}

async function evalBenchmarkDelta(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  const before = context.preSnapshot?.values.boot_time_ms;
  const after = await readBootTime(context.kernel);
  if (typeof before !== 'number' || after == null || before === 0) {
    return { status: STATUS.PARTIAL, message: 'boot time unavailable', hard: false };
  }
  const percent = ((after - before) / before) * 100;
  const maxRegression = condition.maxRegressionPct ?? 20;
  if (percent <= maxRegression) {
    return { status: STATUS.PASS, message: `boot regression ${percent.toFixed(1)}%` };
  }
  return {
    status: STATUS.FAIL,
    message: `boot regression ${percent.toFixed(1)}% > ${maxRegression}%`,
    hard: true,
  };
}

const POSTCONDITION_HANDLERS: Record<
  Postcondition['kind'],
  (condition: Postcondition, context: VerificationContext) => Promise<PostconditionResult> | PostconditionResult
> = {
  sysctl_equals: evalSysctlEquals,
  file_contains: evalFileContains,
  service_active: evalServiceActive,
  no_kernel_error: evalNoKernelError,
  metric_within: evalMetricWithin,
  benchmark_delta: evalBenchmarkDelta,
};

export async function evaluatePostcondition(
  condition: Postcondition,
  context: VerificationContext,
): Promise<PostconditionResult> {
  try {
    const handler = POSTCONDITION_HANDLERS[condition.kind];
    return await handler(condition, context);
  } catch (error) {
    return {
      status: STATUS.FAIL,
      message: error instanceof Error ? error.message : String(error),
      hard: condition.hard !== false,
      error,
    };
  }
}

async function readMetric(
  kernel: KernelInterface,
  metric: string,
  preSnapshot?: PreActionSnapshot | null,
): Promise<number | null> {
  if (metric === 'psi.memory.avg10') {
    try {
      const raw = await kernel.readFile('/proc/pressure/memory');
      const match = /some avg10=([\d.]+)/.exec(raw);
      const fallback = preSnapshot?.values['psi.memory.avg10'];
      return match?.[1] ? Number(match[1]) : typeof fallback === 'number' ? fallback : null;
    } catch {
      const fallback = preSnapshot?.values['psi.memory.avg10'];
      return typeof fallback === 'number' ? fallback : null;
    }
  }
  return null;
}

async function readBootTime(kernel: KernelInterface): Promise<number | null> {
  try {
    const { stdout } = await kernel.runCommand('systemd-analyze', []);
    const match = /= ([\d.]+)s/.exec(stdout);
    return match?.[1] ? Math.round(Number(match[1]) * 1_000) : null;
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runVerification(
  spec: VerificationSpec | null,
  context: VerificationContext,
): Promise<VerificationResult> {
  if (!spec?.postconditions.length) {
    return { passed: true, badge: 'verified', results: [], hardFailures: 0, softWarnings: 0 };
  }
  if (spec.verifyAfterMs > 0) await sleep(spec.verifyAfterMs);

  const results: VerificationResult['results'] = [];
  for (const condition of spec.postconditions) {
    const row = await evaluatePostcondition(condition, context);
    results.push({ kind: condition.kind, ...row, hard: condition.hard !== false });
  }

  const hardFailures = results.filter((row) => row.status === STATUS.FAIL && row.hard).length;
  const softWarnings = results.filter(
    (row) => row.status === STATUS.PARTIAL || (row.status === STATUS.FAIL && !row.hard),
  ).length;
  const passed = hardFailures === 0;
  const badge: VerificationBadge = !passed
    ? 'unverified'
    : softWarnings > 0
      ? 'partial'
      : 'verified';

  return {
    passed,
    badge,
    results,
    hardFailures,
    softWarnings,
    summary: passed
      ? `Verification passed (${results.filter((row) => row.status === STATUS.PASS).length}/${results.length} conditions, ${softWarnings} soft warnings)`
      : `Verification failed (${hardFailures} hard failures)`,
  };
}

export default { runVerification, evaluatePostcondition };
