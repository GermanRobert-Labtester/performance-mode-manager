// TUI screen mixin: custommode
import tuning from '../../shared/tuning/tuning-service.js';
import { canonicalProcessName } from '../../shared/tuning/process-policy.js';

type ThemeColors = {
  bold: string;
  dim: string;
  reset: string;
  success: string;
  warning: string;
  error: string;
  primary: string;
};

type CustomHost = {
  running: boolean;
  theme: ThemeColors;
  services: Array<{ name: string; safe?: boolean }>;
  processes: Array<{ name: string; cpu: number; killable?: boolean }>;
  customServices: Set<string>;
  customProcesses: Set<string>;
  clear(): void;
  printHeader(): void;
  ask(prompt: string): Promise<string>;
  delay(ms: number): Promise<unknown>;
  toggle(set: Set<string>, name: string): void;
  applyCustom(): Promise<void>;
};

type ProcRow = { name: string; cpu: number };

function buildKillableProcesses(host: CustomHost): ProcRow[] {
  // Aggregate by canonical name so toggles survive validation
  // (raw command lines can carry metacharacters the profile rejects)
  // and duplicate instances of one app collapse into a single entry.
  const killableByName = new Map<string, ProcRow>();
  for (const proc of host.processes) {
    if (proc.killable === false || !tuning.isKillableProcess(proc.name)) continue;
    const name = canonicalProcessName(proc.name);
    const existing = killableByName.get(name);
    if (existing) existing.cpu += proc.cpu;
    else killableByName.set(name, { name, cpu: proc.cpu });
  }
  return [...killableByName.values()]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 10);
}

function printCustomLists(host: CustomHost, topProcesses: ProcRow[]): void {
  const { bold, dim, reset, success, warning } = host.theme;

  console.log(`${bold}Services${reset} ${dim}(s<n> to toggle)${reset}`);
  host.services.forEach((service, idx) => {
    const checked = host.customServices.has(service.name) ? `${success}[x]${reset}` : `${dim}[ ]${reset}`;
    const caution = service.safe ? '' : ` ${warning}⚠${reset}`;
    console.log(`  ${checked} s${String(idx + 1).padEnd(2)} ${service.name}${caution}`);
  });

  console.log(`\n${bold}Top Processes${reset} ${dim}(p<n> to toggle)${reset}`);
  topProcesses.forEach((proc, idx) => {
    const checked = host.customProcesses.has(proc.name) ? `${success}[x]${reset}` : `${dim}[ ]${reset}`;
    console.log(`  ${checked} p${String(idx + 1).padEnd(2)} ${proc.name.substring(0, 40)} ${dim}${proc.cpu.toFixed(1)}%${reset}`);
  });
}

async function handleToggle(
  host: CustomHost,
  answer: string,
  topProcesses: ProcRow[],
): Promise<boolean> {
  const match = /^([sp])(\d+)$/.exec(answer);
  if (!match) {
    console.log(`${host.theme.error}Unknown command: ${answer}${host.theme.reset}`);
    await host.delay(800);
    return false;
  }
  const [, kind, numStr] = match;
  const index = parseInt(numStr, 10) - 1;
  if (kind === 's') {
    const service = host.services[index];
    if (service) host.toggle(host.customServices, service.name);
  } else {
    const proc = topProcesses[index];
    if (proc) host.toggle(host.customProcesses, proc.name);
  }
  return true;
}

export const showCustomModeMixin = {
  async showCustomMode(this: CustomHost) {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;

      console.log(`${bold}⚙️  Custom Mode${reset}`);
      console.log(`${dim}Toggle individual services and processes, then apply.${reset}\n`);

      const topProcesses = buildKillableProcesses(this);
      printCustomLists(this, topProcesses);

      console.log(`\n${dim}Commands: s<n>/p<n> toggle · c clear · a apply · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      if (answer === 'c') {
        this.customServices.clear();
        this.customProcesses.clear();
        continue;
      }
      if (answer === 'a') {
        await this.applyCustom();
        continue;
      }
      await handleToggle(this, answer, topProcesses);
    }
  },
};
