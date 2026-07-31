// Language-change listener for setupEventListeners.
import { t } from '../i18n.js';
import type { EventListenerHost } from './gui-event-listeners.js';

export { bindSearchAndListListeners } from './gui-event-listeners-lists.js';

export function bindLanguageChange(host: EventListenerHost, signal: AbortSignal): void {
  document.addEventListener('languagechange', () => {
    host.renderServices();
    host.renderProcesses();
    if (host.customMode) host.renderCustomModePicker();
    host.monitor.localize();
    host.appearance.localize();
    host.diagnostics.render();
    const detailPanel = document.getElementById('service-detail-panel');
    detailPanel?.querySelector('.service-detail-title')?.replaceChildren(t('serviceDetails'));
    detailPanel?.querySelector('.service-detail-close')?.setAttribute('aria-label', t('close'));
  }, { signal });
}
