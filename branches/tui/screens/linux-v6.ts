// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Linux V6 — 200 desktop/peripheral features (registry defaultKey)
import { getLinuxV6Snapshot } from '../../shared/linux-v6/index.js';
import { listBySubsystem, SUBSYSTEMS } from '../../shared/linux-v6/feature-catalog.js';

export const showLinuxV6Mixin = {
  async showLinuxV6() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🧩 Linux V6 Desktop Peripherals${reset}`);
      console.log(`${dim}200 features · 20 subsystems: USB, Thunderbolt/USB4, Bluetooth, libinput, tablets, webcam, sensors, udev, media, logind, portals, clipboard, MIME, notifications, a11y, FIDO2, secrets, controllers, search, kiosk.${reset}\n`);
      this.showLoading('Sampling linux-v6');

      let snap = null;
      try {
        snap = await getLinuxV6Snapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Linux V6 unavailable: ${error.message}`);
      }

      const cat = snap?.catalog ?? {};
      console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? 200} collectors wired`);

      const health = snap?.crossSubsystem?.health;
      if (health?.score != null) {
        const color = health.level === 'critical' ? danger : health.level === 'warning' ? warning : success;
        console.log(`\n${bold}Cross-subsystem health${reset}`);
        console.log(`  ${color}Score ${health.score}/100 (${health.level})${reset}`);
      }

      for (const key of ['peripherals', 'desktop']) {
        const block = snap?.crossSubsystem?.[key];
        if (!block?.narrative) continue;
        const color = block.status === 'error' ? danger : block.status === 'warning' ? warning : dim;
        console.log(`  ${color}${key}: ${block.narrative.slice(0, 90)}${reset}`);
      }

      for (const sub of SUBSYSTEMS.slice(0, 12)) {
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

export default showLinuxV6Mixin;
