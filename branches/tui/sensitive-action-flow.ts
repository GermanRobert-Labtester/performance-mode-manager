// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// Terminal rendering for the shared three-gate confirmation flow. Uses
// this.ask()-style line input (like showDiagnostics()), not raw-mode —
// these are deliberately slow, text-heavy screens, not a live chart.
const GATE1_MS = 10_000;
const GATE2_MS = 10_000;
const GATE3_MS = 15_000;

async function waitSeconds(tui, ms) {
  const seconds = Math.ceil(ms / 1000);
  for (let remaining = seconds; remaining > 0; remaining--) {
    process.stdout.write(`\r${tui.theme.dim}Please wait ${remaining}s...${tui.theme.reset}   `);
    await tui.delay(1000);
  }
  process.stdout.write(`\r${' '.repeat(40)}\r`);
}

// descriptor: { title, dryRunLines: string[], dangerLines: string[], actionLabel }
// run: async () => ({ success, stdout, stderr })
export async function runSensitiveActionFlow(tui, authSession, descriptor, run) {
  const { bold, dim, reset, danger } = tui.theme;

  tui.clear();
  tui.printHeader();
  console.log(`${bold}${descriptor.title}${reset}\n`);
  descriptor.dryRunLines.forEach(line => console.log(line));
  console.log(`\n${dim}Commands: y continue · Enter/n cancel${reset}`);
  const proceed = (await tui.ask(`${tui.theme.primary}> ${reset}`)).toLowerCase();
  if (proceed !== 'y') return { success: false, cancelledByUser: true };

  // Gate 1: always require a password (starts the soft-cache window).
  // Gate 2: reuses that password while the soft-auth cache is valid — one
  // password for the whole sensitive flow, still with two deliberate waits.
  for (const gateNumber of [1, 2]) {
    tui.clear();
    tui.printHeader();
    console.log(`${danger}${bold}⚠ ${descriptor.title} — Gate ${gateNumber} of 2${reset}\n`);
    descriptor.dangerLines.forEach(line => console.log(line));
    console.log('');
    await waitSeconds(tui, gateNumber === 1 ? GATE1_MS : GATE2_MS);
    const force = gateNumber === 1;
    console.log(
      force
        ? `${dim}Authenticating (password required)...${reset}`
        : `${dim}Confirming privilege (reuses soft password cache if still valid)...${reset}`,
    );
    const auth = await authSession.authenticate({ force });
    if (!auth.ok) {
      tui.showError(`Authentication failed: ${auth.error || 'cancelled'}`);
      await tui.pause();
      return { success: false, error: auth.error || 'Authentication failed or was cancelled.' };
    }
    if (auth.cached) {
      const sec = Math.ceil((auth.remainingMs ?? 0) / 1000);
      console.log(`${dim}Using cached authentication (~${sec}s remaining).${reset}`);
    }
  }

  tui.clear();
  tui.printHeader();
  console.log(`${danger}${bold}⚠ ${descriptor.title} — Final confirmation${reset}\n`);
  descriptor.dangerLines.forEach(line => console.log(line));
  console.log('');
  await waitSeconds(tui, GATE3_MS);
  console.log(`${dim}Type the word "confirm" to proceed, anything else to cancel.${reset}`);
  const finalAnswer = (await tui.ask(`${tui.theme.primary}> ${reset}`)).toLowerCase();
  if (finalAnswer !== 'confirm') return { success: false, cancelledByUser: true };

  console.log(`\n${dim}${descriptor.actionLabel}...${reset}`);
  const result = await run();
  return result;
}
