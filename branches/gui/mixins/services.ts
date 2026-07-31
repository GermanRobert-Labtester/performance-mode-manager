// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { SAFE_SERVICES } from '../../shared/tuning/core-profiles.js';
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';
import { parseActionResult, type NoticeLevel, type RendererService } from '../renderer-contracts.js';
import type { RendererApi } from '../renderer-api.js';

type ServiceAction = 'start' | 'stop';

interface ServicesMixinMethods {
  renderServices(): unknown;
  toggleService(name: string, action: ServiceAction): Promise<void>;
}

interface ServicesMixinHost {
  readonly api: RendererApi;
  readonly serviceSearch: string;
  readonly services: readonly RendererService[];
  safeRender(label: string, render: () => unknown): unknown;
  setupSmartTooltips(): void;
  startAction(key: string): boolean;
  finishAction(key: string): void;
  reloadData(): Promise<unknown>;
  showNotification(message: string, type?: NoticeLevel): unknown;
}

// Keep the legacy UI_STRINGS API as a compatibility boundary while its values
// come from the active catalogue. Existing and future renderers can use this
// object without bypassing runtime language switching.
const UI_STRINGS = {
  get SERVICE_DETAILS_TOOLTIP() { return t('detailsTooltip'); },
  get SERVICE_ACTIVE() { return t('active'); },
  get SERVICE_INACTIVE() { return t('inactive'); },
  get SERVICE_STOP() { return t('stop'); },
  get SERVICE_START() { return t('start'); },
  get FEDORA_INFO_TOOLTIP() { return t('fedoraTooltip'); }
};

const FEDORA_SERVICE_MARKERS = ['ModemManager', 'irqbalance', 'thermald', 'switcheroo'] as const;

function serviceMeta(name: string): { what: string; impact: string; power: string } {
  const rawServiceInfo: unknown = Reflect.get(SAFE_SERVICES, name);
  const serviceInfo = typeof rawServiceInfo === 'object' && rawServiceInfo !== null
    ? rawServiceInfo
    : {};
  const whatValue: unknown = Reflect.get(serviceInfo, 'what');
  const impactValue: unknown = Reflect.get(serviceInfo, 'impact');
  const powerValue: unknown = Reflect.get(serviceInfo, 'power');
  return {
    what: typeof whatValue === 'string' ? whatValue : 'No description available.',
    impact: typeof impactValue === 'string' ? impactValue : 'Unknown',
    power: typeof powerValue === 'string' ? powerValue : '?',
  };
}

function isFedoraSpecific(name: string): boolean {
  return FEDORA_SERVICE_MARKERS.some(marker => name.includes(marker));
}

function renderServiceCard(service: RendererService): string {
  const meta = serviceMeta(service.name);
  const what = service.description || meta.what;
  const impactClass = meta.impact.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'unknown';
  const isSafe = service.safe !== false;
  const impactBadge = `
        <span class="impact-indicator impact-${impactClass}">
          ${escapeHtml(meta.impact)} Impact
        </span>
      `;
  const fedoraBadge = isFedoraSpecific(service.name)
    ? '<span class="fedora-badge">Fedora-Specific</span>'
    : '';
  const tooltipContent = `
        <div class="service-tooltip" data-tooltip-for="${escapeHtml(service.name)}">
          <strong>${escapeHtml(service.name)}</strong>
          <p>${escapeHtml(what)}</p>
          ${impactBadge}
          ${meta.power ? `<p>Power impact: ${escapeHtml(meta.power)}</p>` : ''}
          <p><em>${UI_STRINGS.SERVICE_DETAILS_TOOLTIP}</em></p>
        </div>
      `;
  const action = service.active ? 'stop' : 'start';
  const actionLabel = service.active ? UI_STRINGS.SERVICE_STOP : UI_STRINGS.SERVICE_START;
  return `
      <div class="service-item${isSafe ? '' : ' service-item-caution'}" data-service-name="${escapeHtml(service.name)}" role="listitem">
        ${tooltipContent}
        <div class="service-item-header">
          <div class="item-info">
            <span class="item-name">
              ${escapeHtml(service.name)}
              ${!isSafe ? `<span class="caution-badge" title="${t('safeCaution')}">⚠ ${t('caution')}</span>` : ''}
              ${fedoraBadge}
              <button type="button" class="info-icon" title="${t('fedoraTooltip')}" aria-label="${t('fedoraTooltip')}">ℹ️</button>
            </span>
            <span class="item-description">
              ${escapeHtml(service.description || '')}
              ${impactBadge}
            </span>
          </div>
          <div class="service-item-actions">
            <span class="status-badge ${service.active ? 'active' : 'inactive'}">
              ${service.active ? UI_STRINGS.SERVICE_ACTIVE : UI_STRINGS.SERVICE_INACTIVE}
            </span>
            <button type="button" class="action-btn ${action}"
                    data-action="${action}"
                    data-service-name="${escapeHtml(service.name)}"
                    aria-label="${actionLabel} ${escapeHtml(service.name)}">
              ${actionLabel}
            </button>
          </div>
        </div>
      </div>
    `;
}

export const servicesMixin: ServicesMixinMethods & ThisType<ServicesMixinHost & ServicesMixinMethods> = {
  renderServices() {
    return this.safeRender('services', () => {
      const container = document.getElementById('services-list');
      if (!container) return;

      const needle = this.serviceSearch.trim().toLowerCase();
      const services = needle
        ? this.services.filter(service => `${service.name} ${service.description || ''}`.toLowerCase().includes(needle))
        : this.services;
      if (services.length === 0) {
        updateHtml(container, `<div class="loading">${escapeHtml(t('noMatchingServices'))}</div>`);
        return;
      }

      if (!updateHtml(container, services.map(renderServiceCard).join(''))) return;
      this.setupSmartTooltips();
    });
  },
  async toggleService(name: string, action: ServiceAction): Promise<void> {
    const actionKey = `service:${name}`;
    if (!this.startAction(actionKey)) return;
    try {
      const result = parseActionResult(action === 'stop'
        ? await this.api.stopService(name)
        : await this.api.startService(name));
      this.showNotification(
        result.success
          ? t(action === 'stop' ? 'serviceStopped' : 'serviceStarted', { service: name })
          : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('serviceActionFailed', { error: error instanceof Error ? error.message : String(error) }), 'error');
    } finally {
      this.finishAction(actionKey);
    }
  }
};

export type { ServicesMixinMethods };
