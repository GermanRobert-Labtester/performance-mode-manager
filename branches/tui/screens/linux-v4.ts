// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Linux V4 — Landlock, seccomp, PTP, TLS, fabrics, LSM, eBPF (key: Z)
import { getLinuxV4Snapshot } from '../../shared/linux-v4/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v4/feature-catalog.js';

export const showLinuxV4Mixin = {
  async showLinuxV4() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🛡  Linux V4 Diagnostics${reset}`);
      console.log(`${dim}110 features: Landlock, seccomp, immutable OS, PTP, TLS, networkd, storage fabrics, LSM, eBPF, app behaviour. (Z)${reset}\n`);
      this.showLoading('Sampling linux-v4');

      let snap = null;
      try {
        snap = await getLinuxV4Snapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Linux V4 unavailable: ${error.message}`);
      }

      const cat = snap?.catalog ?? {};
      console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? 110} collectors wired`);

      const health = snap?.crossSubsystem?.health;
      if (health?.score != null) {
        const color = health.level === 'critical' ? danger : health.level === 'warning' ? warning : success;
        console.log(`\n${bold}Cross-subsystem health${reset}`);
        console.log(`  ${color}Score ${health.score}/100 (${health.level})${reset}`);
      }

      for (const key of ['sandbox', 'tls', 'timing', 'storage']) {
        const block = snap?.crossSubsystem?.[key];
        if (!block?.narrative) continue;
        const color = block.status === 'error' ? danger : block.status === 'warning' ? warning : dim;
        console.log(`  ${color}${key}: ${block.narrative.slice(0, 90)}${reset}`);
      }

      for (const sub of SUBSYSTEMS.slice(0, 8)) {
        const rows = listBySubsystem(sub)
          .map(f => ({ id: f.id, ...(snap?.features?.[f.id] ?? {}) }))
          .filter(f => f.status === 'warning' || f.status === 'error');
        if (!rows.length) continue;
        console.log(`\n${bold}${sub}${reset}`);
        for (const row of rows.slice(0, 3)) {
          const color = row.status === 'error' ? danger : warning;
          console.log(`  ${color}#${row.id ?? '?'} ${row.narrative?.slice(0, 72) ?? '—'}${reset}`);
        }
      }

      console.log(`\n${dim}[r] refresh  [q] back${reset}`);
      const choice = await this.ask('Choice: ');
      if (choice === 'q' || choice === 'esc') return;
    }
  },
};

export default showLinuxV4Mixin;
