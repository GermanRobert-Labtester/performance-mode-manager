// TUI screen mixin: advanced
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import advancedTuning from '../../shared/monitoring/advanced-tuning-service.js';
import unifiedConfig from '../../shared/tuning/unified-config-service.js';
import { failureText } from './result-text.js';
import { printAdvancedPanels } from './advanced-panels.js';

const WORKLOADS = new Set(['desktop', 'audio', 'realtime', 'database', 'vm', 'server']);

async function handleAdvancedAction(host, answer: string, snapshot): Promise<'continue' | 'stay'> {
  if (answer === 'r') return 'continue';

  if (answer === 'w') {
    const wl = (await host.ask('Workload (desktop/audio/realtime/database/vm/server): ')).toLowerCase();
    if (WORKLOADS.has(wl)) {
      await unifiedConfig.saveConfig({ workload: wl });
      host.showSuccess(`Workload set to ${wl}`);
    } else {
      host.showWarning('Unknown workload');
    }
    await host.delay(1200);
    return 'continue';
  }

  if (answer === 'a' && snapshot?.thp?.recommended?.policy) {
    const result = await advancedTuning.applyThpPolicy(snapshot.thp.recommended.policy, sensitiveAuth);
    if (result.success) host.showSuccess(`THP policy → ${snapshot.thp.recommended.policy}`);
    else host.showError(failureText(result, 'THP apply failed'));
    await host.delay(1200);
    return 'continue';
  }

  if (answer === 'c' && snapshot?.tcp?.recommended) {
    const result = await advancedTuning.applyTcpCongestion(snapshot.tcp.recommended);
    if (result.success) host.showSuccess(`TCP congestion → ${snapshot.tcp.recommended}`);
    else host.showError(result.error || 'TCP apply failed');
    await host.delay(1200);
    return 'continue';
  }

  return 'stay';
}

export const showAdvancedMixin = {
  async showAdvanced() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      const workload = unifiedConfig.getConfig().workload ?? 'desktop';
      console.log(`${bold}🔬 Advanced Tuning${reset}`);
      console.log(`${dim}Workload: ${workload} · THP, NUMA, realtime sched, modules, I/O, TCP, RPS${reset}\n`);
      this.showLoading('Sampling advanced tuning');

      let snapshot = null;
      try {
        snapshot = await advancedTuning.getAdvancedTuningSnapshot({ workload });
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Advanced tuning unavailable: ${error.message}`);
      }

      printAdvancedPanels(this, snapshot);

      console.log(`\n${dim}Commands: w workload · a apply THP · c apply TCP · r refresh · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      await handleAdvancedAction(this, answer, snapshot);
    }
  }
};
