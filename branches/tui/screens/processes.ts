// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: processes
import { formatBytes } from '../../shared/format.js';

export const showProcessesMixin = {
  async showProcesses() {
    this.clear();
    this.printHeader();
    const { bold, dim, reset } = this.theme;

    console.log(`${bold}💻 Top Processes (by CPU)${reset}`);
    console.log(`${dim}${this.processes.length} processes${reset}\n`);

    const sorted = [...this.processes].sort((a, b) => b.cpu - a.cpu);
    sorted.slice(0, 15).forEach((proc, idx) => {
      const cpuBar = this.progressBar.render(proc.cpu, 100, '');
      const name = proc.name.substring(0, 24).padEnd(24);
      console.log(
        `${String(idx + 1).padStart(2)}. ${name} ${cpuBar}  ` +
        `${dim}RAM${reset} ${formatBytes(proc.rss).padStart(7)}`
      );
    });

    await this.pause();
  }
};
