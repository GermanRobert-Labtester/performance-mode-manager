// Settings screen render + choice loop.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

function printSettingsRows(host: Host): void {
  const { bold, dim, reset } = host.theme;
  for (const row of host.settingsRows()) {
    if (row.section) {
      console.log(`${bold}${row.section}${reset}`);
      continue;
    }
    const label = row.label.padEnd(22);
    const value = row.value ? `${row.value}  ` : '';
    console.log(`  ${dim}${row.key}.${reset} ${label} ${value}${dim}${row.hint}${reset}`);
  }
}

async function applyChoiceResult(host: Host, answer: string): Promise<'continue' | 'done'> {
  const result = await host.applySettingsChoice(answer);
  if (result === null) {
    host.showWarning(`Unknown option: ${answer}`);
    await host.delay(800);
    return 'continue';
  }
  if (result.blocked) {
    host.showWarning(result.blocked);
    await host.delay(1000);
    return 'continue';
  }
  if (result.changed) {
    await host.saveConfig();
    if (result.message) {
      host.showSuccess(result.message);
      await host.delay(700);
    }
  }
  return 'continue';
}

export async function runSettingsLoop(host: Host): Promise<void> {
  await host.ensureDeveloperSettingsLoaded();
  while (host.running) {
    host.clear();
    host.printHeader();
    const { bold, dim, reset, warning } = host.theme;

    console.log(`${bold}⚙ Settings${reset}`);
    console.log(`${dim}Everything persists to your TUI config as soon as you change it.${reset}`);
    if (host.developerModeEnabled) {
      console.log(`${warning}Developer settings are ON — high-risk features unlocked.${reset}`);
    }
    console.log('');

    printSettingsRows(host);

    console.log(`\n${dim}Commands: <number> change · Enter back${reset}`);
    const answer = (await host.ask(`${host.theme.primary}> ${reset}`)).toLowerCase();
    if (!host.running || answer === '') return;

    await applyChoiceResult(host, answer);
  }
}
