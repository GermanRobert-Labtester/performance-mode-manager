// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Linux Deep — 160-feature subsystem diagnostics
import { getLinuxDeepSnapshot } from '../../shared/linux-deep/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-deep/feature-catalog.js';

export const showLinuxDeepMixin = {
  async showLinuxDeep() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🐧 Linux Deep Diagnostics${reset}`);
      console.log(`${dim}160 cross-subsystem features: scheduling, PAM, SSH, quotas, QoS, NUMA, hardening.${reset}\n`);
      this.showLoading('Sampling linux-deep');

      let snap = null;
      try {
        snap = await getLinuxDeepSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Linux Deep unavailable: ${error.message}`);
      }

      const cat = snap?.catalog ?? {};
      console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? 160} collectors wired`);

      const risk = snap?.features?.[151] ?? snap?.crossSubsystem?.features?.[151];
      if (risk) {
        const color = risk.status === 'error' ? danger : risk.status === 'warning' ? warning : success;
        console.log(`\n${bold}System risk${reset}`);
        console.log(`  ${color}${risk.narrative ?? '—'}${reset}`);
        for (const rec of (risk.recommendations ?? []).slice(0, 3)) {
          console.log(`  ${dim}→ ${rec}${reset}`);
        }
      }

      for (const sub of SUBSYSTEMS.slice(0, 6)) {
        const rows = listBySubsystem(sub)
          .map(f => snap?.features?.[f.id])
          .filter(f => f && (f.status === 'warning' || f.status === 'error'));
        if (!rows.length) continue;
        console.log(`\n${bold}${sub}${reset}`);
        for (const row of rows.slice(0, 4)) {
          const color = row.status === 'error' ? danger : warning;
          console.log(`  ${color}#${row.id ?? '?'} ${row.narrative?.slice(0, 72) ?? '—'}${reset}`);
        }
      }

      const explain = snap?.features?.[160]?.data?.summary;
      if (explain) {
        console.log(`\n${bold}NL summary${reset}`);
        console.log(`  ${dim}${explain.slice(0, 120)}${reset}`);
      }

      console.log(`\n${dim}[r] refresh  [q] back${reset}`);
      const choice = await this.ask('Choice: ');
      if (choice === 'q' || choice === 'esc') return;
    }
  },
};