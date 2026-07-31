// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { renderProcessPanel, renderProcessModes } from '../gui-processes.js';
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';
import type { ProcessViewId } from '../../shared/process-views.js';
import type { RendererProcess } from '../renderer-contracts.js';

interface ProcessesMixinMethods {
  renderProcesses(): unknown;
}

interface ProcessesMixinHost {
  readonly processView: ProcessViewId;
  readonly processSearch: string;
  readonly processes: readonly RendererProcess[];
  safeRender(label: string, render: () => unknown): unknown;
}

export const processesMixin: ProcessesMixinMethods & ThisType<ProcessesMixinHost & ProcessesMixinMethods> = {
  renderProcesses() {
    return this.safeRender('processes', () => {
    const modes = document.getElementById('process-modes');
    updateHtml(modes, renderProcessModes(this.processView));

    const container = document.getElementById('processes-list');
    if (!container) return;
    const needle = this.processSearch.trim().toLowerCase();
    const processes = needle
      ? this.processes.filter(process => `${process.name} ${process.user || ''} ${process.pid}`.toLowerCase().includes(needle))
      : this.processes;
    updateHtml(container, processes.length === 0
      ? `<div class="loading">${escapeHtml(t('noMatchingProcesses'))}</div>`
      : renderProcessPanel(processes, this.processView));
    });
  }
};

export type { ProcessesMixinMethods };
