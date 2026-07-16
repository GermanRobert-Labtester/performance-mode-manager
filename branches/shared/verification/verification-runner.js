// Post-action verification runner.

const STATUS = Object.freeze({ PASS: 'pass', FAIL: 'fail', PARTIAL: 'partial' });

export async function evaluatePostcondition(cond, ctx) {
  const { kernel, params, preSnapshot } = ctx;
  try {
    switch (cond.kind) {
      case 'sysctl_equals': {
        const key = cond.key ?? params.key;
        const expected = cond.expected ?? String(params.value ?? params.expected ?? '');
        const actual = await kernel.readSysctl(key);
        if (actual === expected) return { status: STATUS.PASS, message: `${key} = ${actual}` };
        return {
          status: cond.hard === false ? STATUS.PARTIAL : STATUS.FAIL,
          message: `${key}: expected ${expected}, got ${actual}`,
          hard: cond.hard !== false,
        };
      }
      case 'file_contains': {
        const text = await kernel.readFile(cond.path ?? params.path);
        const needle = cond.expected ?? params.contains ?? '';
        if (text.includes(needle)) return { status: STATUS.PASS, message: `${cond.path} contains expected text` };
        return { status: STATUS.FAIL, message: `${cond.path} missing expected content`, hard: true };
      }
      case 'service_active': {
        const unit = cond.unit ?? params.unit ?? `${params.name}.service`;
        const { stdout } = await kernel.runCommand('systemctl', ['is-active', unit]);
        const state = stdout.trim();
        const expected = cond.expected ?? 'active';
        if (state === expected) return { status: STATUS.PASS, message: `${unit} is ${state}` };
        return { status: STATUS.FAIL, message: `${unit} is ${state}, expected ${expected}`, hard: true };
      }
      case 'no_kernel_error': {
        const dmesg = ctx.dmesgSince ?? [];
        const pattern = cond.pattern ?? '';
        const hit = dmesg.some(line => line.toLowerCase().includes(pattern.toLowerCase()));
        if (!hit) return { status: STATUS.PASS, message: `No kernel errors matching "${pattern}"` };
        return { status: STATUS.FAIL, message: `Kernel error matched "${pattern}"`, hard: true };
      }
      case 'metric_within': {
        const waitSec = cond.waitSec ?? 0;
        if (waitSec > 0) await sleep(waitSec * 1000);
        const metric = cond.metric ?? '';
        const value = await readMetric(kernel, metric, preSnapshot);
        const max = cond.max ?? Infinity;
        if (value == null) return { status: STATUS.PARTIAL, message: `${metric} unavailable`, hard: false };
        if (value <= max) return { status: STATUS.PASS, message: `${metric} = ${value} (≤ ${max})` };
        return { status: STATUS.PARTIAL, message: `${metric} = ${value} exceeds ${max}`, hard: false };
      }
      case 'benchmark_delta': {
        const before = preSnapshot?.values?.boot_time_ms;
        const after = await readBootTime(kernel);
        if (before == null || after == null) return { status: STATUS.PARTIAL, message: 'boot time unavailable', hard: false };
        const pct = ((after - before) / before) * 100;
        const maxReg = cond.maxRegressionPct ?? 20;
        if (pct <= maxReg) return { status: STATUS.PASS, message: `boot regression ${pct.toFixed(1)}%` };
        return { status: STATUS.FAIL, message: `boot regression ${pct.toFixed(1)}% > ${maxReg}%`, hard: true };
      }
      default:
        return { status: STATUS.PARTIAL, message: `Unknown condition ${cond.kind}`, hard: false };
    }
  } catch (error) {
    return {
      status: STATUS.FAIL,
      message: error?.message ?? String(error),
      hard: cond.hard !== false,
      error,
    };
  }
}

async function readMetric(kernel, metric, preSnapshot) {
  if (metric === 'psi.memory.avg10') {
    try {
      const raw = await kernel.readFile('/proc/pressure/memory');
      const m = /some avg10=([\d.]+)/.exec(raw);
      return m ? Number(m[1]) : preSnapshot?.values?.['psi.memory.avg10'];
    } catch {
      return preSnapshot?.values?.['psi.memory.avg10'];
    }
  }
  if (metric === 'cpu.temp') return null;
  return null;
}

async function readBootTime(kernel) {
  try {
    const { stdout } = await kernel.runCommand('systemd-analyze', []);
    const m = /= ([\d.]+)s/.exec(stdout);
    return m ? Math.round(Number(m[1]) * 1000) : null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

export async function runVerification(spec, ctx) {
  if (!spec?.postconditions?.length) {
    return { passed: true, badge: 'verified', results: [], hardFailures: 0, softWarnings: 0 };
  }
  if (spec.verifyAfterMs > 0) await sleep(spec.verifyAfterMs);

  const results = [];
  for (const cond of spec.postconditions) {
    const row = await evaluatePostcondition(cond, ctx);
    results.push({ kind: cond.kind, ...row, hard: cond.hard !== false });
  }

  const hardFailures = results.filter(r => r.status === STATUS.FAIL && r.hard).length;
  const softWarnings = results.filter(r => r.status === STATUS.PARTIAL || (r.status === STATUS.FAIL && !r.hard)).length;
  const passed = hardFailures === 0;

  let badge = 'verified';
  if (!passed) badge = 'unverified';
  else if (softWarnings > 0) badge = 'partial';

  return {
    passed,
    badge,
    results,
    hardFailures,
    softWarnings,
    summary: passed
      ? `Verification passed (${results.filter(r => r.status === STATUS.PASS).length}/${results.length} conditions, ${softWarnings} soft warnings)`
      : `Verification failed (${hardFailures} hard failures)`,
  };
}

export { STATUS };
export default { runVerification, evaluatePostcondition };