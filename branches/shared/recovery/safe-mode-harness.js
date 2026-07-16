// Safe Mode Test — apply, stress, monitor, revert on failure.

export const STRESS_PROFILES = Object.freeze({
  memory: { cmd: 'stress-ng', args: ['--vm', '2', '--vm-bytes', '60%', '--timeout', '30s'], label: 'Memory pressure' },
  cpu: { cmd: 'stress-ng', args: ['--cpu', '0', '--timeout', '30s'], label: 'CPU saturation' },
  network: { cmd: 'ping', args: ['-c', '30', '127.0.0.1'], label: 'Network loopback' },
  io: { cmd: 'stress-ng', args: ['--io', '4', '--timeout', '20s'], label: 'I/O stress' },
});

export function stressProfileForFix(fix) {
  const type = fix?.type ?? '';
  if (/zram|swappiness|memory|cgroup/i.test(type)) return 'memory';
  if (/scheduler|profile|epp|cpu/i.test(type)) return 'cpu';
  if (/network|sysctl.*net/i.test(type)) return 'network';
  if (/io|scheduler/i.test(type)) return 'io';
  return 'cpu';
}

export class SafeModeHarness {
  constructor({ kernel, durationSec = 30, onEvent } = {}) {
    this.kernel = kernel;
    this.durationSec = durationSec;
    this.onEvent = onEvent ?? (() => {});
  }

  async run(fix, { applyFn, revertFn }) {
    const profile = STRESS_PROFILES[stressProfileForFix(fix)];
    const events = [];
    let applyResult = null;
    let stressResult = null;
    let survived = true;

    try {
      const baselineDmesg = await this.#dmesg();
      applyResult = await applyFn(fix);
      if (applyResult?.success === false) {
        return { survived: false, phase: 'apply', applyResult, events };
      }

      stressResult = await this.#runStress(profile);
      await this.#sleep(this.durationSec * 1000);
      const afterDmesg = await this.#dmesg();

      const newErrors = afterDmesg.slice(baselineDmesg.length).filter(l => /oom|kill|panic|segfault/i.test(l));
      if (newErrors.length) {
        survived = false;
        events.push(...newErrors.map(line => ({ type: 'kernel_error', line })));
      }
      if (stressResult?.code !== 0 && stressResult?.code != null) {
        survived = false;
        events.push({ type: 'stress_exit', code: stressResult.code });
      }
    } catch (error) {
      survived = false;
      events.push({ type: 'exception', message: error?.message });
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

  async #runStress(profile) {
    try {
      return await this.kernel.runCommand(profile.cmd, profile.args, { timeout: (this.durationSec + 10) * 1000 });
    } catch (error) {
      return { code: 1, stderr: error?.message ?? '' };
    }
  }

  async #dmesg() {
    if (Array.isArray(this.kernel.dmesg)) return [...this.kernel.dmesg];
    try {
      const { stdout } = await this.kernel.runCommand('dmesg', ['--ctime']);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  #sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }
}

export default SafeModeHarness;