// Dependency list + detail helpers (extracted so the loop stays smell-free).
import { dependencyService } from '../../shared/tuning/dependency-service.js';

const ACTION_METHODS = {
  i: { method: 'installDependency', label: 'install' },
  r: { method: 'reinstallDependency', label: 'reinstall' },
  x: { method: 'removeDependency', label: 'remove' },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entry = any;

function statusMarker(entry: Entry, theme: Host['theme']): string {
  const { success, dim, warning, reset } = theme;
  if (entry.installed) return `${success}[ok]${reset}`;
  if (entry.supported) return `${warning}[missing]${reset}`;
  return `${dim}[absent]${reset}`;
}

export function printDependencyList(host: Host, shown: Entry[]): void {
  const { bold, dim, reset, primary, success, warning, accent } = host.theme;
  if (shown.length === 0) {
    console.log(`${success}Everything this app can use is installed.${reset}`);
  }

  let index = 0;
  let lastCategory: string | null = null;
  for (const entry of shown) {
    if (entry.category !== lastCategory) {
      console.log(`\n${primary}${bold}${entry.category}${reset}`);
      lastCategory = entry.category;
    }
    index += 1;
    console.log(`  ${accent}${String(index).padStart(2)}${reset}. ${statusMarker(entry, host.theme)} ${bold}${entry.label}${reset}`);
    console.log(`      ${dim}${entry.impact}${reset}`);
    if (!entry.installed && entry.setupHint) {
      console.log(`      ${warning}↳ ${entry.setupHint}${reset}`);
    }
  }
}

export function detailBlockedReason(
  entry: Entry,
  manager: string | null,
  theme: Host['theme'],
): { blocked: boolean; lines: string[] } {
  const { dim, warning, reset, bold } = theme;
  if (entry.availability === 'base') {
    return { blocked: true, lines: [`${dim}This is part of the base system and is not managed here.${reset}`] };
  }
  if (entry.availability === 'thirdparty') {
    const lines = [`${warning}Not in the distribution repositories, so it cannot be installed from here.${reset}`];
    if (entry.setupHint) lines.push(`\n${bold}How to get it:${reset}\n  ${entry.setupHint}`);
    return { blocked: true, lines };
  }
  if (!entry.supported) {
    return {
      blocked: true,
      lines: [`${warning}No ${manager ?? 'package manager'} package for this tool on this system.${reset}`],
    };
  }
  return { blocked: false, lines: [] };
}

async function runDependencyAction(
  host: Host,
  entry: Entry,
  manager: string | null,
  answer: string,
): Promise<boolean> {
  const { dim, reset, danger } = host.theme;
  const action = ACTION_METHODS[answer as keyof typeof ACTION_METHODS];
  if (!action) {
    host.showWarning(`Unknown option: ${answer}`);
    await host.delay(800);
    return false;
  }

  const preview = manager === 'apt' && answer === 'r'
    ? `pkexec apt-get install --reinstall -y ${entry.packageName}`
    : `pkexec ${manager === 'apt' ? 'apt-get' : 'dnf'} ${action.label} -y ${entry.packageName}`;
  console.log(`\n${dim}This will run: ${preview}${reset}`);
  if (answer === 'x') {
    console.log(`${danger}Removing this will disable: ${entry.impact}${reset}`);
  }
  const confirmAnswer = host.sanitizeInput(await host.ask('Proceed? (y/N) ')).toLowerCase();
  if (confirmAnswer !== 'y') return false;

  host.showLoading(`Running ${action.label}`);
  const result = await dependencyService[action.method](entry.id);
  host.clearLoading();
  host.reportResult(result, `${entry.label} ${action.label} succeeded`);
  await host.pause();
  return true;
}

export async function dependencyDetail(
  host: Host,
  entry: Entry,
  manager: string | null,
): Promise<boolean> {
  const { bold, dim, reset, primary, success, warning } = host.theme;

  host.clear();
  host.printHeader();
  console.log(`${bold}${entry.label}${reset} ${dim}(${entry.binary})${reset}\n`);
  console.log(`${dim}Category:${reset} ${entry.category}`);
  console.log(`${dim}Status:${reset}   ${entry.installed ? `${success}installed${reset}` : `${warning}not installed${reset}`}`);
  console.log(`\n${bold}What it does:${reset}\n  ${entry.impact}\n`);

  const gate = detailBlockedReason(entry, manager, host.theme);
  if (gate.blocked) {
    for (const line of gate.lines) console.log(line);
    await host.pause();
    return false;
  }

  console.log(`${dim}Package:${reset}  ${entry.packageName} ${dim}(via ${manager})${reset}`);
  console.log(`\n${dim}Commands: i install · r reinstall · x remove · Enter back${reset}`);
  const answer = host.sanitizeInput(await host.ask(`${primary}> ${reset}`)).toLowerCase();
  if (!host.running || answer === '') return false;

  return runDependencyAction(host, entry, manager, answer);
}

export async function ensureStatuses(host: Host, statuses: Entry[] | null): Promise<Entry[]> {
  if (statuses) return statuses;
  host.showLoading('Checking installed tools');
  const next = await dependencyService.checkAll();
  host.clearLoading();
  return next;
}

export function printSummary(
  host: Host,
  installed: number,
  missingCount: number,
  manager: string | null,
): void {
  const { dim, reset, success, warning } = host.theme;
  console.log(
    `${success}${installed} installed${reset} ${dim}·${reset} `
    + `${missingCount > 0 ? warning : dim}${missingCount} missing${reset} ${dim}·${reset} `
    + `${dim}package manager: ${manager ?? 'none detected'}${reset}\n`,
  );
}
