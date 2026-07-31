// TUI Profiles & Automation screen.

import profilesAutomationService from '../../shared/profiles-automation/profiles-automation-service.js';

type AutomationHost = {
  ask(prompt: string): Promise<string>;
  pause(): Promise<void>;
  showAutomationMenu(): Promise<void>;
};

async function toggleAutomation(snap: { enabled?: boolean }): Promise<void> {
  await profilesAutomationService.setEnabled(!snap.enabled);
  console.log(snap.enabled ? 'Automation disabled' : 'Automation enabled');
}

async function simulateRules(): Promise<void> {
  const preview = await profilesAutomationService.previewAll();
  const firing = (preview.rules ?? []).filter((r: { wouldFire?: boolean }) => r.wouldFire);
  console.log(`${firing.length} rule(s) would fire`);
  firing.slice(0, 5).forEach((r: { ruleName?: string; action?: { params?: { profileKey?: string } } }) => {
    console.log(`  • ${r.ruleName}: ${r.action?.params?.profileKey}`);
  });
}

async function restoreProfile(): Promise<void> {
  const result = await profilesAutomationService.restorePreviousProfile();
  console.log(result?.success === true ? '✓ Restored' : `✗ ${result?.error ?? 'failed'}`);
}

function listRules(snap: { rules?: Array<{ enabled?: boolean; name?: string; action?: { params?: { profileKey?: string } } }> }): void {
  for (const rule of (snap.rules ?? []).slice(0, 12)) {
    console.log(`  ${rule.enabled === false ? '○' : '●'} ${rule.name} → ${rule.action?.params?.profileKey}`);
  }
}

async function resetDefaults(): Promise<void> {
  await profilesAutomationService.resetToDefaults();
  console.log('✓ Default rules restored');
}

export const showAutomationMixin = {
  async showAutomationMenu(this: AutomationHost) {
    console.clear();
    console.log('\n⏱️  Profiles & Automation\n');
    const snap = await profilesAutomationService.getSnapshot();
    console.log(`Engine: ${snap.enabled ? 'ON' : 'OFF'} · Profile: ${snap.currentProfile ?? '—'}`);
    console.log(`Battery: ${snap.context?.onBattery ? 'yes' : 'no'} ${snap.context?.batteryPercent ?? ''}% · Temp: ${snap.context?.cpuTempC ?? '—'}°C`);
    console.log(`Screen: ${snap.context?.screenState ?? '—'} · Network: ${snap.context?.networkState ?? '—'}`);
    if (snap.evaluation?.primary) {
      console.log(`Would apply: ${snap.evaluation.primary.action?.params?.profileKey} (${snap.evaluation.primary.reason})`);
    }
    console.log('\n  1. Toggle automation on/off');
    console.log('  2. Simulate all rules');
    console.log('  3. Restore previous profile');
    console.log('  4. List rules');
    console.log('  5. Reset defaults');
    console.log('  r. Refresh');
    console.log('  Enter. Back\n');

    const choice = await this.ask('Choice: ');
    if (!choice || choice === '\n') return;

    const handlers: Record<string, () => Promise<void> | void> = {
      '1': () => toggleAutomation(snap),
      '2': () => simulateRules(),
      '3': () => restoreProfile(),
      '4': () => listRules(snap),
      '5': () => resetDefaults(),
      r: async () => {
        await this.showAutomationMenu();
      },
    };

    const key = choice.toLowerCase() === 'r' ? 'r' : choice;
    const handler = handlers[key];
    if (!handler) {
      await this.pause();
      return;
    }
    await handler();
    if (key !== 'r') await this.pause();
  },
};

export default showAutomationMixin;
