// Profile apply / confirm / result reporting for the TUI.
import { PROFILES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { riskLevelFor, formatRiskLabel, riskTuiToken } from '../shared/ui/risk-levels.js';
import tuning from '../shared/tuning/tuning-service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export function reportResult(host: Host, result: {
  success?: boolean;
  warnings?: string[];
  error?: string;
}, successMessage: string): void {
  const { success, error, reset, warning, dim } = host.theme;
  if (result.success) {
    console.log(`${success}✓ ${successMessage}${reset}`);
    return;
  }
  const issues = (result.warnings?.length ? result.warnings : [result.error]).filter(Boolean);
  if (issues.length === 0) {
    console.log(`${error}✗ Failed for an unknown reason${reset}`);
    return;
  }
  console.log(`${warning}⚠ Applied with ${issues.length} issue(s):${reset}`);
  issues.forEach((issue: string) => console.log(`  ${dim}• ${issue}${reset}`));
}

export async function confirmProfileApply(host: Host, profileKey: string): Promise<boolean> {
  const confirmInfo = PROFILES_REQUIRING_CONFIRMATION[profileKey];
  if (!confirmInfo) return true;

  try {
    const profile = PROFILES[profileKey];
    const { bold, reset, warning, danger, dim } = host.theme;
    const risk = riskLevelFor(profileKey);
    const riskColor = host.theme[riskTuiToken(risk)] ?? '';
    console.log(`\n${riskColor}${bold}${formatRiskLabel(risk)}${reset}`);
    console.log(`${warning}${bold}⚠  ${confirmInfo.title || profile?.name}${reset}`);
    console.log(`${dim}${confirmInfo.summary}${reset}\n`);
    console.log(`${bold}What will happen:${reset}`);
    (confirmInfo.actions ?? []).forEach((action: string) => console.log(`  ${dim}•${reset} ${action}`));
    if (confirmInfo.risks?.length) {
      console.log(`\n${danger}${bold}Please note:${reset}`);
      confirmInfo.risks.forEach((r: string) => console.log(`  ${danger}•${reset} ${r}`));
    }
    const answer = String(await host.ask(`\n${warning}Apply ${profile?.name}? [y/N]: ${reset}`) ?? '').toLowerCase();
    return answer === 'y' || answer === 'yes';
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    host.showWarning(`Could not confirm profile: ${message}`);
    return false;
  }
}

export async function applyProfile(host: Host, profileKey: string): Promise<void> {
  const profile = PROFILES[profileKey];
  if (!profile) return;

  try {
    const confirmed = await confirmProfileApply(host, profileKey);
    if (!confirmed) {
      console.log(`\n${host.theme.dim}Profile application cancelled.${host.theme.reset}`);
      await host.pause();
      return;
    }

    console.log(`\n${host.theme.primary}Applying ${profile.name}...${host.theme.reset}`);
    console.log(`${host.theme.dim}${profile.description}${host.theme.reset}`);

    const result = await tuning.applyProfile(profile, profileKey);
    host.selectedProfile = tuning.getCurrentProfileKey() || 'none';
    reportResult(host, result, `${profile.name} applied successfully`);

    try {
      await host.loadData();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      host.showWarning(`Profile applied, but refresh failed: ${message}`);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    host.showWarning(`Failed to apply profile: ${message}`);
    console.error('applyProfile failed:', error);
  }
  await host.pause();
}
