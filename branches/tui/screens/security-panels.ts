// Render + action helpers for Security / MAC screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import linuxWideTuning from '../../shared/tuning/linux-wide-tuning-service.js';
import { failureText } from './result-text.js';

type Theme = { bold: string; dim: string; reset: string; warning: string };

type SelinuxSurface = {
  available?: boolean;
  enforcing?: string;
  timeline?: { total?: number; topOffenders?: Array<{ comm?: string; count?: number }> };
  fixes?: Array<{ title?: string; confidence?: number; type?: string; command?: string }>;
  mismatches?: Array<{ path?: string; comm?: string }>;
};

type ApparmorSurface = {
  available?: boolean;
  status?: { total?: number };
  timeline?: { topOffenders?: Array<{ comm?: string; count?: number }> };
  fixes?: Array<{ title?: string; confidence?: number; type?: string; command?: string }>;
};

function printMacFramework(
  theme: Theme,
  sel: SelinuxSurface | undefined,
  aa: ApparmorSurface | undefined,
  mac: { framework?: { label?: string }; primary?: string } | undefined,
): void {
  const { bold, dim, reset, warning } = theme;
  if (!sel?.available && !aa?.available) {
    console.log(`${dim}No SELinux or AppArmor data available on this system.${reset}`);
    return;
  }

  console.log(`${bold}Framework${reset}`);
  console.log(`  MAC: ${mac?.framework?.label ?? mac?.primary ?? '—'} · SELinux: ${sel?.enforcing ?? '—'} · AppArmor profiles: ${aa?.status?.total ?? 0}`);
  if (sel?.timeline?.total) console.log(`  ${warning}${sel.timeline.total} denial(s) in window${reset}`);

  const offenders = sel?.timeline?.topOffenders ?? aa?.timeline?.topOffenders ?? [];
  if (offenders.length) {
    console.log(`\n${bold}Top offenders${reset}`);
    for (const o of offenders.slice(0, 8)) console.log(`  ${o.comm} — ${o.count} denial(s)`);
  }

  const fixes = sel?.fixes ?? aa?.fixes ?? [];
  if (fixes.length) {
    console.log(`\n${bold}Safe fixes${reset}`);
    fixes.slice(0, 6).forEach((f, i) => {
      console.log(`  ${i + 1}. ${f.title} (${Math.round((f.confidence ?? 0) * 100)}%) · ${f.type ?? 'hint'}`);
    });
  }

  const mismatches = sel?.mismatches ?? [];
  if (mismatches.length) {
    console.log(`\n${bold}Context mismatches${reset}`);
    for (const m of mismatches.slice(0, 5)) console.log(`  ${m.path ?? m.comm ?? '—'}`);
  }
}

export function printSecurityPanels(
  theme: Theme,
  surface: Record<string, unknown> | null,
  extended: Record<string, unknown> | null,
): void {
  const { bold, reset } = theme;
  const sel = surface?.selinux as SelinuxSurface | undefined;
  const aa = surface?.apparmor as ApparmorSurface | undefined;
  const mac = surface?.mac as { framework?: { label?: string }; primary?: string } | undefined;

  printMacFramework(theme, sel, aa, mac);

  const highRisk = (extended?.capabilities as { highRisk?: Array<{ comm?: string; pid?: number; summary?: string; capability?: string }> } | undefined)?.highRisk;
  if (highRisk?.length) {
    console.log(`\n${bold}High-risk capabilities${reset}`);
    for (const cap of highRisk.slice(0, 4)) {
      console.log(`  ${cap.comm ?? cap.pid} · ${cap.summary ?? cap.capability ?? 'cap'}`);
    }
  }
}

type FixCandidate = { title?: string; type?: string; command?: string };

async function applyRestoreconFix(
  host,
  fix: FixCandidate,
  sel: SelinuxSurface | undefined,
): Promise<void> {
  if (fix.type !== 'restorecon') {
    host.showError(`Fix "${fix.title}" is manual: ${fix.command ?? 'see diagnostics'}`);
    await host.delay(2000);
    return;
  }
  const path = sel?.mismatches?.find(m => m.comm === fix.title?.split(' ').pop())?.path
    ?? sel?.mismatches?.[0]?.path;
  if (!path) {
    host.showError('No relabel path available for this fix');
    await host.delay(1200);
    return;
  }
  const auth = await sensitiveAuth.authenticate();
  if (!auth?.ok) {
    host.showError('Authentication required');
    await host.delay(1200);
    return;
  }
  const result = await linuxWideTuning.applyRestorecon(path, sensitiveAuth);
  if (result.success) host.showSuccess(`restorecon ${path}`);
  else host.showError(failureText(result, 'restorecon failed'));
  await host.delay(1200);
}

export async function handleSecurityAction(host, answer: string, surface: Record<string, unknown> | null): Promise<void> {
  if (answer === 'r') return;
  const idx = Number.parseInt(answer, 10);
  if (!Number.isFinite(idx) || idx < 1 || idx > 6) return;

  const sel = surface?.selinux as SelinuxSurface | undefined;
  const aa = surface?.apparmor as ApparmorSurface | undefined;
  const fix = (sel?.fixes ?? aa?.fixes ?? [])[idx - 1];
  if (!fix) {
    host.showError('No fix at that index');
    await host.delay(1200);
    return;
  }
  await applyRestoreconFix(host, fix, sel);
}
