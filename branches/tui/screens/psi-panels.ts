// Render + action helpers for PSI screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import psiService from '../../shared/monitoring/psi-service.js';
import psiTuning from '../../shared/tuning/psi-tuning-service.js';
import { failureText, resultField } from './result-text.js';
import {
  printPsiLive,
  printPsiSlicesFlatpak,
  printPsiAnomaliesKernel,
} from './psi-panels-body.js';

type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
  showSuccess(msg: string): void;
  showError(msg: string): void;
  delay(ms: number): Promise<unknown>;
};

export function printPsiPanels(host: Host, snap: Record<string, unknown> | null): void {
  if (!snap) return;
  printPsiLive(host, snap);
  printPsiSlicesFlatpak(host, snap);
  printPsiAnomaliesKernel(host, snap);
}

async function updateBaseline(host: Host): Promise<void> {
  await psiService.updateBaselineFromHistory();
  host.showSuccess('PSI baseline updated from history');
  await host.delay(1200);
}

async function dropCaches(host: Host): Promise<void> {
  const result = await psiTuning.applyRemediation('drop_caches', sensitiveAuth) as {
    success?: boolean;
    error?: string;
    [key: string]: unknown;
  };
  if (result.success) host.showSuccess('Clean page caches dropped');
  else host.showError(failureText(result, 'drop_caches failed'));
  await host.delay(1200);
}

async function oomdKill(host: Host): Promise<void> {
  const result = await psiTuning.applyRemediation('oomd_kill') as {
    success?: boolean;
    error?: string;
    pid?: unknown;
    [key: string]: unknown;
  };
  if (result.success) host.showSuccess(`Terminated pid ${resultField(result, 'pid') ?? 'candidate'}`);
  else host.showError(failureText(result, 'No killable candidate'));
  await host.delay(1200);
}

const PSI_ACTIONS: Record<string, (host: Host) => Promise<void>> = {
  b: updateBaseline,
  d: dropCaches,
  o: oomdKill,
};

export async function handlePsiAction(host: Host, answer: string): Promise<void> {
  if (answer === 'r') return;
  const handler = PSI_ACTIONS[answer];
  if (handler) await handler(host);
}
