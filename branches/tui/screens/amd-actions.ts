// Action handlers for the AMD screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import { applyKernelParam } from '../../shared/tuning/kernel-cmdline-service.js';
import benchmarkService from '../../shared/reporting/benchmark-service.js';
import ryzenadjService from '../../shared/tuning/ryzenadj-service.js';
import amdGpuTuning from '../../shared/tuning/amd-gpu-tuning-service.js';
import { failureText, resultField } from './result-text.js';

const PROFILE_MAP: Record<string, string> = { g: 'gaming', b: 'battery', c: 'compile' };
const PSTATE_MODES = ['active', 'passive', 'guided'];
const DPM_LEVELS = ['auto', 'low', 'high'];

async function requireAuth(host): Promise<boolean> {
  const auth = await sensitiveAuth.authenticate();
  if (auth.ok) return true;
  host.showWarning('Authentication cancelled');
  await host.delay(800);
  return false;
}

async function applyRyzenProfile(host, profileId: string, label: string): Promise<void> {
  if (!(await requireAuth(host))) return;
  const result = await ryzenadjService.applyProfile(profileId, sensitiveAuth);
  if (result.success) host.showSuccess(label);
  else host.showError(result.error || 'RyzenAdj failed');
  await host.delay(1200);
}

async function handlePstate(host, answer: string): Promise<boolean> {
  const isPstate = PSTATE_MODES.includes(answer) || answer === 'p';
  if (!isPstate) return false;
  const { dim, reset } = host.theme;
  const mode = answer === 'p'
    ? (await host.ask(`${dim}Mode (active/passive/guided): ${reset}`)).trim().toLowerCase()
    : answer;
  if (!PSTATE_MODES.includes(mode)) return true;
  if (!(await requireAuth(host))) return true;
  const result = await applyKernelParam('amd_pstate', mode, sensitiveAuth);
  if (result.success) host.showSuccess(`amd_pstate=${mode} queued — reboot required`);
  else host.showError(result.stderr || 'grubby failed');
  await host.delay(1200);
  return true;
}

async function handleDpm(host, answer: string, gpu: Array<{ card?: string }>): Promise<boolean> {
  const isDpm = DPM_LEVELS.includes(answer) || answer === 'd';
  if (!isDpm) return false;
  const { dim, reset } = host.theme;
  const level = answer === 'd'
    ? (await host.ask(`${dim}DPM level (auto/low/high): ${reset}`)).trim().toLowerCase()
    : answer;
  const card = gpu[0]?.card;
  if (!card || !DPM_LEVELS.includes(level)) return true;
  if (!(await requireAuth(host))) return true;
  const result = await amdGpuTuning.setPowerDpmLevel(card, level, { authSession: sensitiveAuth });
  if (result.success) host.showSuccess(`Set ${card} DPM to ${level}`);
  else host.showError(failureText(result, 'DPM write failed'));
  await host.delay(1200);
  return true;
}

async function handleStress(host): Promise<void> {
  try {
    const result = await benchmarkService.runQuickSuite('amd-tui');
    if (result.available) {
      const deltaPct = resultField(result.comparison, 'deltaPct');
      const delta = typeof deltaPct === 'number' ? ` (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%)` : '';
      host.showSuccess(`stress-ng: ${result.score?.toFixed?.(0) ?? '—'} ops/s${delta}`);
    } else {
      host.showWarning(result.note || 'stress-ng unavailable');
    }
  } catch (error) {
    host.showError(`Benchmark failed: ${error.message}`);
  }
  await host.delay(1200);
}

export async function handleAmdAction(
  host,
  answer: string,
  ctx: { scenario: { profileId?: string } | null; gpu: Array<{ card?: string }> },
): Promise<void> {
  if (answer === 'r') return;

  if (PROFILE_MAP[answer]) {
    await applyRyzenProfile(host, PROFILE_MAP[answer], `Applied ${PROFILE_MAP[answer]} profile`);
    return;
  }
  if (answer === 's' && ctx.scenario?.profileId) {
    await applyRyzenProfile(host, ctx.scenario.profileId, `Applied scenario profile ${ctx.scenario.profileId}`);
    return;
  }
  if (await handlePstate(host, answer)) return;
  if (await handleDpm(host, answer, ctx.gpu)) return;
  if (answer === 't') await handleStress(host);
}
