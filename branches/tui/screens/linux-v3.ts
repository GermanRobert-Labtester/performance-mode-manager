// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Linux V3 — 204-feature architecture, containers, DNS, cross-subsystem synthesis
import { getLinuxV3Snapshot } from '../../shared/linux-v3/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v3/feature-catalog.js';

export const showLinuxV3Mixin = {
  async showLinuxV3() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🐧 Linux V3 Diagnostics${reset}`);
      console.log(`${dim}204 features: architecture, containers, DNS, kernel modules, power, encryption, cross-subsystem.${reset}\n`);
      this.showLoading('Sampling linux-v3');

      let snap = null;
      try {
        snap = await getLinuxV3Snapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Linux V3 unavailable: ${error.message}`);
      }

      const cat = snap?.catalog ?? {};
      console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? 204} collectors wired`);

      const health = snap?.crossSubsystem?.health;
      if (health?.score != null) {
        const color = health.level === 'critical' ? danger : health.level === 'warning' ? warning : success;
        console.log(`\n${bold}Cross-subsystem health${reset}`);
        console.log(`  ${color}Score ${health.score}/100${reset}`);
      }

      for (const sub of SUBSYSTEMS.slice(0, 8)) {
        const rows = listBySubsystem(sub)
          .map(f => snap?.features?.[f.id])
          .filter(f => f && (f.status === 'warning' || f.status === 'error'));
        if (!rows.length) continue;
        console.log(`\n${bold}${sub}${reset}`);
        for (const row of rows.slice(0, 3)) {
          const color = row.status === 'error' ? danger : warning;
          console.log(`  ${color}#${row.id ?? '?'} ${row.narrative?.slice(0, 72) ?? '—'}${reset}`);
        }
      }

      const trend = snap?.features?.[204]?.narrative;
      if (trend) {
        console.log(`\n${bold}Trend analyst${reset}`);
        console.log(`  ${dim}${trend.slice(0, 120)}${reset}`);
      }

      console.log(`\n${dim}[r] refresh  [q] back${reset}`);
      const choice = await this.ask('Choice: ');
      if (choice === 'q' || choice === 'esc') return;
    }
  },
};