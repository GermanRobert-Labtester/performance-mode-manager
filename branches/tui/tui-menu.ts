// Main menu loop and choice dispatch.
import { openCommandPalette, runCommandPrompt } from './command-palette.js';
import { getDefaultSearchIndex } from '../shared/ui/search-providers.js';
import { parseKeySpec, matchBinding } from '../shared/ui/keybindings.js';
import { ACTIONS } from '../shared/ui/action-registry.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export async function menuLoop(host: Host): Promise<void> {
  while (host.running) {
    host.clear();
    host.printHeader();
    host.printStats();
    host.printMenu();

    host.atMenuPrompt = true;
    const choice = await host.ask(`\n${host.theme.primary}Select option: ${host.theme.reset}`);
    host.atMenuPrompt = false;
    if (!host.running) return;
    try {
      await handleMenuChoice(host, choice);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      host.showError(`That screen hit an error: ${message}`);
      await host.pause();
    }
  }
}

export async function openPalette(host: Host): Promise<void> {
  const useRawMode = process.stdin.isTTY && !host.screenReaderMode;
  const searchIndex = useRawMode ? await getDefaultSearchIndex() : null;
  const actionId = useRawMode
    ? await openCommandPalette(host, 'menu', host.bindings, { searchIndex })
    : await runCommandPrompt(host, 'menu', host.bindings);
  if (!actionId || actionId === 'palette.open') return;
  await host.runAction(actionId);
}

export async function handleMenuChoice(host: Host, choice: string): Promise<void> {
  const normalized = choice.toLowerCase();

  if (host.paletteRequested) {
    host.paletteRequested = false;
    await openPalette(host);
    return;
  }

  if (choice === ':') {
    const actionId = await runCommandPrompt(host, 'menu', host.bindings);
    if (actionId && actionId !== 'palette.open') await host.runAction(actionId);
    return;
  }

  if (choice.length === 1) {
    const actionId = matchBinding(parseKeySpec(choice), 'menu', 'tui', host.bindings, ACTIONS)
      ?? matchBinding(parseKeySpec(normalized), 'menu', 'tui', host.bindings, ACTIONS);
    if (actionId) {
      await host.runAction(actionId);
      return;
    }
  }

  if (normalized !== '') {
    host.showError(`Unknown option: ${choice}`);
    await host.delay(1000);
  }
}
