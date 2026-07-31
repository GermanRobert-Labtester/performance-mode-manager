// Monitor click handlers (process view, panel focus, kill).
import { asFieldId, asProcessView } from './gui-monitor-parse.js';
import type { MonitorSettings } from './gui-monitor-parse.js';

export type MonitorClickHost = {
  settings: MonitorSettings;
  save(): void;
  applyAttributes(): void;
  render(): void;
  applyProcessView(viewId: unknown): void;
  onKill?: (pid: number) => unknown;
  renderFingerprint: string;
  buildCards(): { length: number };
};

export function handleMonitorClick(host: MonitorClickHost, event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const viewBtn = event.target.closest('[data-process-view]');
    if (viewBtn) {
      host.applyProcessView(viewBtn instanceof HTMLElement ? viewBtn.dataset.processView : null);
      return;
    }
    const navBtn = event.target.closest('[data-panel-index]');
    if (navBtn) {
      const index = Number(navBtn instanceof HTMLElement ? navBtn.dataset.panelIndex : Number.NaN);
      const cardCount = host.buildCards().length;
      if (!Number.isSafeInteger(index) || index < 0 || index >= cardCount) return;
      host.settings.focusIndex = index;
      host.save();
      host.renderFingerprint = '';
      host.render();
      return;
    }
    const killBtn = event.target.closest('[data-action="kill"]');
    if (!killBtn) return;
    const pid = Number(killBtn instanceof HTMLElement ? killBtn.dataset.pid : Number.NaN);
    if (Number.isSafeInteger(pid) && pid > 1) void host.onKill?.(pid);
  }

