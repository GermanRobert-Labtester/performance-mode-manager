// Global event-listener wiring extracted from gui-renderer.
import { warn as logWarn } from '../log.js';
import { forEachSafe } from '../../shared/safe-iter.js';
import {
  bindLanguageChange,
  bindSearchAndListListeners,
} from './gui-event-listeners-part2.js';
import { bindTabs } from './gui-event-listeners-tabs.js';

export interface EventListenerHost {
  listeners: AbortController;
  [key: string]: unknown;
  applyProfile(profile: string): Promise<unknown>;
  onGlobalKeydown(e: KeyboardEvent): void;
  exportConfiguration(): void;
  importConfiguration(): void;
  switchTab(tab: string, el: HTMLElement): void;
  toggleCustomMode(): void;
  debouncedServiceSearch(value: string): void;
  debouncedProcessSearch(value: string): void;
  showServiceDetails(name: string): void;
  toggleService(name: string, action: string): void;
  setProcessView(view: string): void;
  killProcessById(pid: number): void;
  renderServices(): void;
  renderProcesses(): void;
  customMode: unknown;
  renderCustomModePicker(): void;
  monitor: { localize(): void };
  appearance: { localize(): void };
  diagnostics: { render(): void };
  ensureServiceDetailPanel(): void;
}

function bindProfileAndConfig(host: EventListenerHost, signal: AbortSignal): void {
  forEachSafe(document.querySelectorAll<HTMLElement>('.profile-btn:not(#custom-toggle)'), btn => {
    btn.addEventListener('click', (e) => {
      const current = e.currentTarget;
      const profile = current instanceof HTMLElement ? current.dataset.profile : undefined;
      if (profile) host.applyProfile(profile).catch?.(err => {
        logWarn('Profile apply failed:', err);
      });
    }, { signal });
  }, { label: 'bind-profile-btns' });

  window.addEventListener('keydown', (e) => host.onGlobalKeydown(e), { signal });

  document.getElementById('config-export-btn')?.addEventListener('click', () => {
    host.exportConfiguration();
  }, { signal });
  document.getElementById('config-import-btn')?.addEventListener('click', () => {
    host.importConfiguration();
  }, { signal });
}

export function setupEventListeners(host: EventListenerHost): void {
  const { signal } = host.listeners;
  bindProfileAndConfig(host, signal);
  bindTabs(host, signal);
  bindSearchAndListListeners(host, signal);
  bindLanguageChange(host, signal);
  host.ensureServiceDetailPanel();
}
