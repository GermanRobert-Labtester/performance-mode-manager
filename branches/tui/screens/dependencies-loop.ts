// Dependencies screen loop.
import { dependencyService } from '../../shared/tuning/dependency-service.js';
import {
  printDependencyList,
  dependencyDetail,
  ensureStatuses,
  printSummary,
} from './dependencies-detail.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entry = any;

export { printDependencyList, detailBlockedReason, dependencyDetail } from './dependencies-detail.js';

async function handleListAnswer(
  host: Host,
  answer: string,
  shown: Entry[],
  manager: string | null,
  state: { showAll: boolean; statuses: Entry[] | null },
): Promise<'continue' | 'return'> {
  if (answer === 'a') {
    state.showAll = !state.showAll;
    return 'continue';
  }
  if (answer === 'f') {
    state.statuses = null;
    return 'continue';
  }

  if (!/^\d+$/.test(answer)) {
    host.showWarning(`Unknown option: ${answer}`);
    await host.delay(800);
    return 'continue';
  }

  const entry = shown[parseInt(answer, 10) - 1];
  if (!entry) {
    host.showWarning('No such entry.');
    await host.delay(800);
    return 'continue';
  }

  const acted = await dependencyDetail(host, entry, manager);
  if (acted) state.statuses = null;
  return 'continue';
}

export async function runDependenciesLoop(host: Host): Promise<void> {
  const state = { showAll: false, statuses: null as Entry[] | null };

  while (host.running) {
    host.clear();
    host.printHeader();
    const { bold, dim, reset, primary } = host.theme;

    console.log(`${bold}🧩 Dependencies${reset}`);
    console.log(`${dim}External tools this app uses. Missing ones degrade features rather than break the app.${reset}\n`);

    state.statuses = await ensureStatuses(host, state.statuses);
    const manager = await dependencyService.detectPackageManager();
    const relevant = state.statuses.filter((entry: Entry) => entry.relevant);
    const missing = relevant.filter((entry: Entry) => !entry.installed);
    printSummary(host, relevant.length - missing.length, missing.length, manager);

    const shown = state.showAll ? relevant : missing;
    printDependencyList(host, shown);

    console.log(
      `\n${dim}Commands: <number> details/act · a ${state.showAll ? 'show only missing' : 'show all'} `
      + `· f refresh · Enter back${reset}`,
    );
    const answer = host.sanitizeInput(await host.ask(`${primary}> ${reset}`)).toLowerCase();
    if (!host.running || answer === '') return;

    await handleListAnswer(host, answer, shown, manager, state);
  }
}
