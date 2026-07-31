// Typed Safe Mode Test — apply, stress, monitor, revert on failure.

import {
  RealKernelInterface,
  type CommandResult,
  type KernelInterface,
} from '../testing/kernel-interface.js';

export type StressProfileName = 'memory' | 'cpu' | 'network' | 'io';

export interface StressProfile {
  readonly cmd: string;
  readonly args: string[];
  readonly label: string;
}

export interface SafeModeFix {
  readonly type: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export type SafeModeEvent =
  | { readonly type: 'kernel_error'; readonly line: string }
  | { readonly type: 'stress_exit'; readonly code: number }
  | { readonly type: 'exception'; readonly message: string }
  | { readonly type: 'reverted' };

export const STRESS_PROFILES: Readonly<Record<StressProfileName, StressProfile>> = Object.freeze({
  memory: { cmd: 'stress-ng', args: ['--vm', '2', '--vm-bytes', '60%', '--timeout', '30s'], label: 'Memory pressure' },
  cpu: { cmd: 'stress-ng', args: ['--cpu', '0', '--timeout', '30s'], label: 'CPU saturation' },
  network: { cmd: 'ping', args: ['-c', '30', '127.0.0.1'], label: 'Network loopback' },
  io: { cmd: 'stress-ng', args: ['--io', '4', '--timeout', '20s'], label: 'I/O stress' },
});

export function stressProfileForFix(fix: SafeModeFix | null | undefined): StressProfileName {
  const type = fix?.type ?? '';
  if (/zram|swappiness|memory|cgroup/i.test(type)) return 'memory';
  if (/scheduler|profile|epp|cpu/i.test(type)) return 'cpu';
  if (/network|sysctl.*net/i.test(type)) return 'network';
  if (/io|scheduler/i.test(type)) return 'io';
  return 'cpu';
}

export class SafeModeHarness {
  readonly kernel: KernelInterface;
  readonly durationSec: number;
  readonly onEvent: (event: {
    readonly fix: SafeModeFix;
    readonly survived: boolean;
    readonly events: readonly SafeModeEvent[];
    readonly profile: string;
  }) => void;

  constructor({
    kernel = new RealKernelInterface(),
    durationSec = 30,
    onEvent,
  }: {
    readonly kernel?: KernelInterface;
    readonly durationSec?: number;
    readonly onEvent?: SafeModeHarness['onEvent'];
  } = {}) {
    this.kernel = kernel;
    this.durationSec = durationSec;
    this.onEvent = onEvent ?? (() => {});
  }

  async run(
    fix: SafeModeFix,
    {
      applyFn,
      revertFn,
    }: {
      readonly applyFn: (fix: SafeModeFix) => unknown | Promise<unknown>;
      readonly revertFn?: (fix: SafeModeFix) => unknown | Promise<unknown>;
    },
  ) {
    const profile = STRESS_PROFILES[stressProfileForFix(fix)];
    const events: SafeModeEvent[] = [];
    let applyResult: unknown = null;
    let stressResult: CommandResult | null = null;
    let survived = true;

    try {
      const baselineDmesg = await this.#dmesg();
      applyResult = await applyFn(fix);
      if (typeof applyResult === 'object' && applyResult !== null && Reflect.get(applyResult, 'success') === false) {
        return { survived: false, phase: 'apply', applyResult, events };
      }

      stressResult = await this.#runStress(profile);
      await this.#sleep(this.durationSec * 1000);
      const afterDmesg = await this.#dmesg();

      const newErrors = afterDmesg.slice(baselineDmesg.length).filter(l => /oom|kill|panic|segfault/i.test(l));
      if (newErrors.length) {
        survived = false;
        events.push(...newErrors.map((line): SafeModeEvent => ({ type: 'kernel_error', line })));
      }
      if (stressResult?.code !== 0 && stressResult?.code != null) {
        survived = false;
        events.push({ type: 'stress_exit', code: stressResult.code });
      }
    } catch (error: unknown) {
      survived = false;
      events.push({ type: 'exception', message: error instanceof Error ? error.message : String(error) });
    }

    if (!survived && revertFn) {
      await revertFn(fix);
      events.push({ type: 'reverted' });
    }

    this.onEvent({ fix, survived, events, profile: profile.label });
    return {
      survived,
      stressTested: survived,
      profile: profile.label,
      applyResult,
      stressResult,
      events,
    };
  }

  async #runStress(profile: StressProfile): Promise<CommandResult> {
    try {
      return await this.kernel.runCommand(profile.cmd, profile.args, { timeout: (this.durationSec + 10) * 1000 });
    } catch (error: unknown) {
      return { code: 1, stdout: '', stderr: error instanceof Error ? error.message : String(error) };
    }
  }

  async #dmesg(): Promise<string[]> {
    if (Array.isArray(this.kernel.dmesg)) return [...this.kernel.dmesg];
    try {
      const { stdout } = await this.kernel.runCommand('dmesg', ['--ctime']);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  #sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export default SafeModeHarness;
