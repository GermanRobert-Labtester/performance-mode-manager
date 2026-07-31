// Action handlers for the Memory screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import linuxWideTuning from '../../shared/tuning/linux-wide-tuning-service.js';
import tuning from '../../shared/tuning/tuning-service.js';
import { failureText } from './result-text.js';

async function requireAuth(host): Promise<boolean> {
  const auth = await sensitiveAuth.authenticate();
  if (auth?.ok) return true;
  host.showError('Authentication required');
  await host.delay(1200);
  return false;
}

async function protectTopCandidate(host, mem: Record<string, unknown> | null): Promise<void> {
  const top = (mem?.oomDashboard as { topKillCandidates?: Array<{ pid?: number; comm?: string }> } | undefined)
    ?.topKillCandidates?.[0];
  if (!top?.pid) {
    host.showError('No process to protect');
    await host.delay(1200);
    return;
  }
  if (!(await requireAuth(host))) return;
  const result = await linuxWideTuning.setProcessOomScoreAdj(top.pid, -500, sensitiveAuth);
  if (result.success) host.showSuccess(`Protected ${top.comm} (pid ${top.pid})`);
  else host.showError(failureText(result, 'OOM adjust failed'));
  await host.delay(1200);
}

async function applySwappiness(host, mem: Record<string, unknown> | null): Promise<void> {
  const sw = mem?.swappiness as { shouldChange?: boolean; recommended?: number } | undefined;
  if (!sw?.shouldChange) return;
  const result = await tuning.setSwappiness(sw.recommended);
  if (result.success) host.showSuccess(`swappiness=${sw.recommended}`);
  else host.showError(result.error || 'Swappiness apply failed');
  await host.delay(1200);
}

async function applyMinFree(host, mem: Record<string, unknown> | null): Promise<void> {
  const minFree = mem?.minFree as { recommended?: number } | undefined;
  if (!minFree?.recommended) return;
  if (!(await requireAuth(host))) return;
  const result = await linuxWideTuning.setMinFreeKbytes(minFree.recommended, sensitiveAuth);
  if (result.success) host.showSuccess(`min_free_kbytes=${minFree.recommended}`);
  else host.showError(failureText(result, 'min_free_kbytes apply failed'));
  await host.delay(1200);
}

async function protectPipewire(host): Promise<void> {
  if (!(await requireAuth(host))) return;
  const result = await linuxWideTuning.applyOomScoreAdjust('pipewire', 'hard', sensitiveAuth);
  if (result.success) host.showSuccess('pipewire OOM protection applied');
  else host.showError(failureText(result, 'OOM protection failed'));
  await host.delay(1200);
}

type MemHandler = (host, mem: Record<string, unknown> | null) => Promise<void>;

const MEMORY_ACTIONS: Record<string, MemHandler> = {
  p: protectTopCandidate,
  s: applySwappiness,
  m: applyMinFree,
  w: (host) => protectPipewire(host),
};

export async function handleMemoryAction(host, answer: string, mem: Record<string, unknown> | null): Promise<void> {
  if (answer === 'r') return;
  const handler = MEMORY_ACTIONS[answer];
  if (handler) await handler(host, mem);
}
