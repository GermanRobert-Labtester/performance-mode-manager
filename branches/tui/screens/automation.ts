// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI Profiles & Automation screen.

import profilesAutomationService from '../../shared/profiles-automation/profiles-automation-service.js';

export const showAutomationMixin = {
  async showAutomationMenu() {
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

    if (choice === '1') {
      await profilesAutomationService.setEnabled(!snap.enabled);
      console.log(snap.enabled ? 'Automation disabled' : 'Automation enabled');
    } else if (choice === '2') {
      const preview = await profilesAutomationService.previewAll();
      const firing = (preview.rules ?? []).filter(r => r.wouldFire);
      console.log(`${firing.length} rule(s) would fire`);
      firing.slice(0, 5).forEach(r => console.log(`  • ${r.ruleName}: ${r.action?.params?.profileKey}`));
    } else if (choice === '3') {
      const result = await profilesAutomationService.restorePreviousProfile();
      console.log(result?.success !== false ? '✓ Restored' : `✗ ${result?.error ?? 'failed'}`);
    } else if (choice === '4') {
      for (const rule of snap.rules.slice(0, 12)) {
        console.log(`  ${rule.enabled === false ? '○' : '●'} ${rule.name} → ${rule.action?.params?.profileKey}`);
      }
    } else if (choice === '5') {
      await profilesAutomationService.resetToDefaults();
      console.log('✓ Default rules restored');
    } else if (choice.toLowerCase() === 'r') {
      await this.showAutomationMenu();
      return;
    }
    await this.pause();
  },
};

export default showAutomationMixin;