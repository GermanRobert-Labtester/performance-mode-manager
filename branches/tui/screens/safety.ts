// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI Safety & Trust screen.

import safetyService from '../../shared/safety/safety-service.js';

export const showSafetyMixin = {
  async showSafetyMenu() {
    console.clear();
    console.log('\n🛡️  Safety & Trust\n');
    console.log('  1. One-click rollback');
    console.log('  2. Simulate profile (performance)');
    console.log('  3. Apply timed profile (30 min)');
    console.log('  4. Verify audit journal');
    console.log('  5. List recent transactions');
    console.log('  r. Refresh status');
    console.log('  Enter. Back\n');

    const choice = await this.ask('Choice: ');
    if (!choice || choice === '\n') return;

    if (choice === '1') {
      const result = await safetyService.rollbackOneClick();
      console.log(result?.success ? '✓ Rollback succeeded' : `✗ ${result?.error ?? 'failed'}`);
    } else if (choice === '2') {
      const sim = await safetyService.simulateProfile('performance');
      console.log(sim?.summary ?? sim?.error ?? 'done');
      console.log(`Risk: ${sim?.risk ?? 'unknown'}`);
    } else if (choice === '3') {
      const result = await safetyService.applyTimedProfile('performance', 30);
      console.log(result?.success
        ? `✓ Timed profile until ${new Date(result.expiresAt).toLocaleTimeString()}`
        : `✗ ${result?.error ?? 'failed'}`);
    } else if (choice === '4') {
      const verify = await safetyService.journalVerify();
      console.log(verify?.valid ? '✓ Journal chain valid' : `✗ ${verify?.reason ?? 'invalid'}`);
    } else if (choice === '5') {
      const txns = await safetyService.listTransactions({ limit: 5 });
      for (const t of txns) console.log(`  ${t.id} — ${t.status} — ${t.label}`);
    } else if (choice.toLowerCase() === 'r') {
      const timed = safetyService.getTimedProfileStatus();
      console.log(timed ? `Timed: ${timed.profileKey} (${timed.minutes}m)` : 'No timed profile active');
    }
    await this.pause();
  },

  async safetyRollback() {
    const result = await safetyService.rollbackOneClick();
    this.reportResult(
      { success: result?.success !== false, error: result?.error, warnings: result?.warnings },
      'Rollback completed',
    );
    await this.pause();
  },

  async safetySimulate() {
    await this.showSafetyMenu();
  },

  async safetyJournal() {
    const verify = await safetyService.journalVerify();
    console.log(verify?.valid ? '✓ Audit journal valid' : `✗ ${verify?.reason ?? 'invalid'}`);
    const rows = await safetyService.journalList({ limit: 8 });
    rows.forEach(r => console.log(`  ${r.entry?.kind} — ${(r.hash ?? '').slice(0, 12)}`));
    await this.pause();
  },
};

export default showSafetyMixin;