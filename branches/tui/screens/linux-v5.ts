// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Linux V5 — 240 net-new features (key: 5 via palette; registry defaultKey)
import { getLinuxV5Snapshot } from '../../shared/linux-v5/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v5/feature-catalog.js';

export const showLinuxV5Mixin = {
  async showLinuxV5() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🧩 Linux V5 Diagnostics${reset}`);
      console.log(`${dim}240 features · 24 subsystems: LVM, netfs, D-Bus, keyrings, smartcard, Bluetooth, USB, HID, camera, graphics, XDG, gaming, remote, PCIe, RAS, crypto, supply chain, kernel, IPC, firewall, media, FUSE, Android.${reset}\n`);
      this.showLoading('Sampling linux-v5');

      let snap = null;
      try {
        snap = await getLinuxV5Snapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Linux V5 unavailable: ${error.message}`);
      }

      const cat = snap?.catalog ?? {};
      console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? 240} collectors wired`);

      const health = snap?.crossSubsystem?.health;
      if (health?.score != null) {
        const color = health.level === 'critical' ? danger : health.level === 'warning' ? warning : success;
        console.log(`\n${bold}Cross-subsystem health${reset}`);
        console.log(`  ${color}Score ${health.score}/100 (${health.level})${reset}`);
      }

      for (const key of ['storage', 'trust']) {
        const block = snap?.crossSubsystem?.[key];
        if (!block?.narrative) continue;
        const color = block.status === 'error' ? danger : block.status === 'warning' ? warning : dim;
        console.log(`  ${color}${key}: ${block.narrative.slice(0, 90)}${reset}`);
      }

      for (const sub of SUBSYSTEMS.slice(0, 10)) {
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

export default showLinuxV5Mixin;
