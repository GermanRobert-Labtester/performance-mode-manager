import type { MainProcessDependencies } from '../main.js';
import {
  normalizeLoopFindings,
  normalizeLoopProcesses,
  normalizeLoopStats,
  type LoopProcess,
  type LoopStats,
} from './optimizationLoopNormalize.js';

type Deps = MainProcessDependencies;

async function collectLoopContext(deps: Deps): Promise<{ processes: LoopProcess[]; stats: LoopStats }> {
  const { monitor } = deps;
  const [processes, system, extended] = await Promise.all([
    monitor.getProcesses().catch(() => []),
    monitor.getSystemStats().catch(() => null),
    monitor.getExtendedStats().catch(() => null),
  ]);
  return {
    processes: normalizeLoopProcesses(processes),
    stats: normalizeLoopStats(system, extended),
  };
}

export function handleMeasure(deps: Deps) {
  const { optimizationLoop, safeIpc } = deps;
  return safeIpc(async () => optimizationLoop.measure(await collectLoopContext(deps)));
}

export function handleRecommend(deps: Deps) {
  const { optimizationLoop, diagnosis, safeIpc } = deps;
  return safeIpc(async () => {
    const context = await collectLoopContext(deps);
    const [findings, measure] = await Promise.all([
      diagnosis.getFindings().catch(() => []),
      optimizationLoop.measure(context).catch(() => null),
    ]);
    return optimizationLoop.recommend({
      findings: normalizeLoopFindings(findings),
      ...context,
      measure,
    });
  });
}

export function handlePreview(deps: Deps, fix: unknown) {
  const { optimizationLoop, asOptimizationFix, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    const context = await collectLoopContext(deps);
    const measure = await optimizationLoop.measure(context).catch(() => ({}));
    return optimizationLoop.preview(validFix, measure);
  });
}

export function handleApply(deps: Deps, fix: unknown) {
  const { optimizationLoop, asOptimizationFix, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    return optimizationLoop.apply(validFix, { userConfirmed: true });
  });
}

export function handleVerify(deps: Deps, sessionId: unknown) {
  const { optimizationLoop, safeIpc } = deps;
  return safeIpc(async () => {
    const { stats } = await collectLoopContext(deps);
    const id = typeof sessionId === 'string' ? sessionId : null;
    return optimizationLoop.verify({ sessionId: id, afterStats: stats });
  });
}

export function handleFullCycle(deps: Deps, fix: unknown) {
  const { optimizationLoop, diagnosis, asOptimizationFix, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const validFix = asOptimizationFix(fix);
    if (!validFix) return ipcError('Invalid optimisation fix');
    const context = await collectLoopContext(deps);
    const findings = await diagnosis.getFindings().catch(() => []);
    return optimizationLoop.runFullCycle(validFix, {
      ...context,
      findings: normalizeLoopFindings(findings),
      afterStats: context.stats,
    });
  });
}

export function handleHistory(deps: Deps, limit: unknown) {
  const { optimizationLoop, safeIpc } = deps;
  return safeIpc(async () => {
    const n = Number(limit);
    return optimizationLoop.getHistory({ limit: Number.isFinite(n) ? n : 50 });
  });
}

export function handleBisect(deps: Deps, window: unknown) {
  const { optimizationLoop, asBisectWindow, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const valid = asBisectWindow(window);
    if (!valid) return ipcError('Invalid bisect window');
    return optimizationLoop.buildBisectPlan(valid);
  });
}

export function handleBisectAdvance(deps: Deps, payload: unknown, verdict: unknown) {
  const { optimizationLoop, asBisectWindow, asBisectVerdict, safeIpc, ipcError } = deps;
  return safeIpc(async () => {
    const validVerdict = asBisectVerdict(verdict);
    if (!validVerdict) return ipcError('Invalid bisect verdict');
    if (validVerdict === 'build') {
      const valid = asBisectWindow(payload);
      if (!valid) return ipcError('Invalid bisect window');
      return optimizationLoop.buildBisectPlan(valid);
    }
    if (!payload || typeof payload !== 'object') return ipcError('Invalid bisect plan');
    return optimizationLoop.advanceBisect(payload as never, validVerdict);
  });
}

export function handleProviders(deps: Deps) {
  const { optimizationLoop, safeIpc } = deps;
  return safeIpc(async () => {
    const measure = await optimizationLoop.measure().catch(() => ({}));
    const hardware = typeof measure === 'object' && measure !== null
      ? Reflect.get(measure, 'hardware')
      : {};
    return optimizationLoop.listProviders({
      hardware: typeof hardware === 'object' && hardware !== null ? hardware : {},
    });
  });
}

export function handleBootLab(deps: Deps) {
  const { optimizationLoop, safeIpc } = deps;
  return safeIpc(async () => {
    const { execFileAsync } = await import('../../shared/exec.js');
    const [analyzeText, blameText] = await Promise.all([
      execFileAsync('systemd-analyze', [], { timeout: 8000 })
        .then((r: { stdout?: unknown }) => String(r.stdout ?? ''))
        .catch(() => ''),
      execFileAsync('systemd-analyze', ['blame'], { timeout: 12000, maxBuffer: 4 * 1024 * 1024 })
        .then((r: { stdout?: unknown }) => String(r.stdout ?? ''))
        .catch(() => ''),
    ]);
    const measure = await optimizationLoop.measure().catch(() => ({}));
    const baseline = typeof measure === 'object' && measure !== null
      ? Reflect.get(measure, 'baseline')
      : null;
    const bootTimeMs = typeof baseline === 'object' && baseline !== null
      ? Reflect.get(baseline, 'bootTimeMs')
      : null;
    return optimizationLoop.analyseBoot({
      analyzeText,
      blameText,
      baselineMs: typeof bootTimeMs === 'number' && Number.isFinite(bootTimeMs) ? bootTimeMs : null,
    });
  });
}
