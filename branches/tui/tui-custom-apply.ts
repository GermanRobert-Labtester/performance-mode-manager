// Custom mode apply for the TUI.
import tuning from '../shared/tuning/tuning-service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export async function applyCustom(host: Host): Promise<void> {
  if (host.customServices.size === 0 && host.customProcesses.size === 0) {
    console.log(`${host.theme.warning}Nothing selected.${host.theme.reset}`);
    await host.delay(900);
    return;
  }

  console.log(`\n${host.theme.primary}Applying custom configuration...${host.theme.reset}`);
  const result = await tuning.applyProfile({
    services: [...host.customServices],
    processes: [...host.customProcesses],
    settings: {},
  }, 'custom');

  host.selectedProfile = tuning.getCurrentProfileKey() || 'none';
  host.reportResult(result, 'Custom configuration applied');
  try {
    await host.loadData();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    host.showWarning(`Configuration applied, but refresh failed: ${message}`);
  }
  await host.pause();
}
