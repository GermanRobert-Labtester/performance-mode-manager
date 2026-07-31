// Render + action helpers for Stability screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import desktopStabilityTuning from '../../shared/tuning/desktop-stability-tuning-service.js';
import { failureText } from './result-text.js';
import { printStabilityBody, printStabilityTail } from './stability-panels-body.js';

type Host = {
  theme: { bold: string; dim: string; reset: string };
  severityPrefix(level: string): string;
  showSuccess(msg: string): void;
  showError(msg: string): void;
  delay(ms: number): Promise<unknown>;
};

export function printStabilityPanels(host: Host, snap: Record<string, unknown> | null): void {
  if (!snap) return;
  printStabilityBody(host, snap);
  printStabilityTail(host, snap);
}

export async function handleStabilityAction(host: Host, answer: string): Promise<void> {
  if (answer === 'r') return;
  if (answer === 'z') {
    const result = await desktopStabilityTuning.applySchedulerPreset('zen-desktop');
    if (result.success) host.showSuccess('Zen Desktop scheduler preset applied');
    else host.showError(result.error || 'Preset failed');
    await host.delay(1200);
    return;
  }
  if (answer === 'w') {
    const result = await desktopStabilityTuning.applyWatchdogSysctl('softlockup_panic', 1, sensitiveAuth);
    if (result.success) host.showSuccess('softlockup_panic=1');
    else host.showError(failureText(result, 'Watchdog apply failed'));
    await host.delay(1200);
    return;
  }
  if (answer === 's') {
    const result = await desktopStabilityTuning.setSystemdWatchdog('30s', '10min', sensitiveAuth);
    if (result.success) host.showSuccess('systemd watchdog drop-in written');
    else host.showError(failureText(result, 'systemd watchdog failed'));
    await host.delay(1200);
  }
}
