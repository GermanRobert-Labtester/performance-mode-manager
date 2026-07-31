// TUI Safety & Trust screen.

import safetyService from '../../shared/safety/safety-service.js';

type SafetyHost = {
  ask(prompt: string): Promise<string>;
  pause(): Promise<void>;
  showSafetyMenu(): Promise<void>;
  reportResult(result: unknown, message: string): void;
};

async function oneClickRollback(): Promise<void> {
  const result = await safetyService.rollbackOneClick();
  console.log(result?.success ? '✓ Rollback succeeded' : `✗ ${result?.error ?? 'failed'}`);
}

async function simulatePerformance(): Promise<void> {
  const sim = await safetyService.simulateProfile('performance');
  console.log(sim?.summary ?? sim?.error ?? 'done');
  console.log(`Risk: ${sim?.risk ?? 'unknown'}`);
}

async function applyTimed(): Promise<void> {
  const result = await safetyService.applyTimedProfile('performance', 30);
  console.log(result?.success
    ? `✓ Timed profile until ${new Date(result.expiresAt).toLocaleTimeString()}`
    : `✗ ${result?.error ?? 'failed'}`);
}

async function verifyJournal(): Promise<void> {
  const verify = await safetyService.journalVerify();
  console.log(verify?.valid ? '✓ Journal chain valid' : `✗ ${verify?.reason ?? 'invalid'}`);
}

async function listTransactions(): Promise<void> {
  const txns = await safetyService.listTransactions({ limit: 5 });
  for (const t of txns) console.log(`  ${t.id} — ${t.status} — ${t.label}`);
}

function printTimedStatus(): void {
  const timed = safetyService.getTimedProfileStatus();
  console.log(timed ? `Timed: ${timed.profileKey} (${timed.minutes}m)` : 'No timed profile active');
}

export const showSafetyMixin = {
  async showSafetyMenu(this: SafetyHost) {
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

    const handlers: Record<string, () => Promise<void> | void> = {
      '1': () => oneClickRollback(),
      '2': () => simulatePerformance(),
      '3': () => applyTimed(),
      '4': () => verifyJournal(),
      '5': () => listTransactions(),
      r: () => printTimedStatus(),
    };

    const key = choice.toLowerCase() === 'r' ? 'r' : choice;
    const handler = handlers[key];
    if (handler) await handler();
    await this.pause();
  },

  async safetyRollback(this: SafetyHost) {
    const result = await safetyService.rollbackOneClick();
    this.reportResult(
      { success: result?.success === true, error: result?.error, warnings: result?.warnings },
      'Rollback completed',
    );
    await this.pause();
  },

  async safetySimulate(this: SafetyHost) {
    await this.showSafetyMenu();
  },

  async safetyJournal(this: SafetyHost) {
    const verify = await safetyService.journalVerify();
    console.log(verify?.valid ? '✓ Audit journal valid' : `✗ ${verify?.reason ?? 'invalid'}`);
    const rows = await safetyService.journalList({ limit: 8 });
    rows.forEach((r) => {
      const entry = r.entry as { kind?: string } | undefined;
      console.log(`  ${entry?.kind} — ${(r.hash ?? '').slice(0, 12)}`);
    });
    await this.pause();
  },
};

export default showSafetyMixin;
