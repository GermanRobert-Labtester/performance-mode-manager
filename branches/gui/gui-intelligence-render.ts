// Pure HTML builders for the intelligence dashboard panel.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import type {
  BootPlotView,
  SystemIntelligenceView,
} from './gui-intelligence-parse.js';
import {
  renderBoot,
  renderCpuThermal,
  renderMemory,
  renderNetwork,
  renderStorage,
} from './gui-intelligence-render-panels.js';

export {
  renderMemory,
  renderBootPlot,
  renderBoot,
  renderThermalSparkline,
  renderCpuThermal,
  renderNetwork,
  renderStorage,
} from './gui-intelligence-render-panels.js';

export function renderIntelligenceHtml(
  data: SystemIntelligenceView,
  bootPlot: BootPlotView | null,
): string {
  return `
      <div class="monitor-controls"><button type="button" class="action-btn" data-intel-refresh>${escapeHtml(t('intelRefresh'))}</button></div>
      ${renderCpuThermal(data, data.cpuThermal)}${renderMemory(data.memory)}${renderNetwork(data, data.network)}
      ${renderBoot(data, data.boot, bootPlot)}${renderStorage(data, data.storage)}`;
}
