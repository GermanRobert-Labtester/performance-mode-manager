// Profile apply flow for EnhancedGUI.
import { PROFILES } from '../shared/tuning/core-profiles.js';
import { buildComparisonReport } from '../shared/reporting/comparison-service.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { recovery } from '../shared/error-recovery.js';
import { error as logError, warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { asRecord, parseActionResult, parseSystemStats, textValue, type SystemStats } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';

export type RendererProfileHost = {
  api: RendererApi;
  showNotification(msg: string, type?: string, opts?: unknown): void;
  confirmProfileApply(profileKey: string): Promise<boolean>;
  loadActiveProfile(): Promise<unknown>;
  reloadData(): Promise<unknown>;
  renderComparison(report: unknown): void;
};

export async function applyProfile(host: RendererProfileHost, profileKey: string): Promise<void> {
  const profile = asRecord(Reflect.get(PROFILES, profileKey));
  if (!profile) {
    logError(`Unknown profile: ${profileKey}`);
    host.showNotification(t('unknownProfile', { profile: profileKey }), 'error');
    return;
  }

  const confirmed = await host.confirmProfileApply(profileKey);
  if (!confirmed) {
    host.showNotification(t('cancelled'), 'info');
    return;
  }

  const btn = document.querySelector<HTMLButtonElement>(`[data-profile="${CSS.escape(profileKey)}"]`);
  if (btn) {
    btn.disabled = true;
    btn.classList.add('loading');
    btn.setAttribute('aria-busy', 'true');
  }

  host.showNotification(t('applyingProfile', { profile: textValue(profile.name, 500) ?? profileKey }), 'info', { groupKey: `profile:${profileKey}:applying` });
  let beforeStats: SystemStats | null = null;
  try {
    const snapshot = await recovery.run('pre-profile-stats', () => host.api.getExtendedStats(), { retries: 0 });
    beforeStats = asRecord(snapshot) ? parseSystemStats(snapshot) : null;
  } catch {
    beforeStats = null;
  }
  try {
    const result = parseActionResult(await host.api.applyProfile(profile, profileKey));
    const message = result.success
      ? t('profileApplied')
      : t('profileIssues', { issues: (result.warnings || [result.error]).filter(Boolean).join(', ') });
    host.showNotification(message, result.success ? 'success' : 'error');
    if (result.success && beforeStats) {
      try {
        const afterStats = parseSystemStats(await host.api.getExtendedStats());
        host.renderComparison(buildComparisonReport({
          before: { cpu: beforeStats.cpu, ram: beforeStats.ram, gpu: beforeStats.gpu },
          after: { cpu: afterStats.cpu, ram: afterStats.ram, gpu: afterStats.gpu },
          metrics: [
            { key: 'cpu', label: 'CPU', unit: '%', higherIsBetter: false },
            { key: 'ram', label: 'RAM', unit: '%', higherIsBetter: false },
            { key: 'gpu', label: 'GPU', unit: '%', higherIsBetter: false },
          ],
          changePoint: Date.now(),
        }));
      } catch (error) {
        logWarn('Profile comparison render failed:', error);
      }
    }
    await host.loadActiveProfile();
    await host.reloadData();
  } catch (error) {
    host.showNotification(t('profileFailed', { error: sanitizeErrorMessage(error) }), 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('loading');
      btn.removeAttribute('aria-busy');
    }
  }
}
