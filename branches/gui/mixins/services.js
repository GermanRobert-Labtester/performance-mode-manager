// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { SAFE_SERVICES } from '../../shared/tuning/core-profiles.js';
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';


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


export const servicesMixin = {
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

    const html = services.map(service => {
      const serviceInfo = SAFE_SERVICES[service.name] || {};
      const what = serviceInfo.what || service.description || 'No description available.';
      const impact = serviceInfo.impact || 'Unknown';
      const power = serviceInfo.power || '?';
      const isSafe = service.safe !== false;

      // Impact indicator badge
      const impactBadge = `
        <span class="impact-indicator impact-${impact.toLowerCase()}">
          ${impact} Impact
        </span>
      `;

      // Fedora-specific badge for relevant services
      const fedoraBadge = service.name.includes('ModemManager') || 
                          service.name.includes('irqbalance') ||
                          service.name.includes('thermald') ||
                          service.name.includes('switcheroo') ? 
        '<span class="fedora-badge">Fedora-Specific</span>' : '';

      // Detailed tooltip content
      const tooltipContent = `
        <div class="service-tooltip" data-tooltip-for="${escapeHtml(service.name)}">
          <strong>${escapeHtml(service.name)}</strong>
          <p>${escapeHtml(what)}</p>
          ${impactBadge}
          ${power ? `<p>Power impact: ${power}</p>` : ''}
          <p><em>${UI_STRINGS.SERVICE_DETAILS_TOOLTIP}</em></p>
        </div>
      `;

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
            <button type="button" class="action-btn ${service.active ? 'stop' : 'start'}"
                    data-action="${service.active ? 'stop' : 'start'}" 
                    data-service-name="${escapeHtml(service.name)}"
                    aria-label="${service.active ? UI_STRINGS.SERVICE_STOP : UI_STRINGS.SERVICE_START} ${escapeHtml(service.name)}">
              ${service.active ? UI_STRINGS.SERVICE_STOP : UI_STRINGS.SERVICE_START}
            </button>
          </div>
        </div>
      </div>
    `;
    }).join('');

    if (!updateHtml(container, html)) return;

    this.setupSmartTooltips();
    });
  },
  async toggleService(name, action) {
    const actionKey = `service:${name}`;
    if (!this.startAction(actionKey)) return;
    try {
      const result = action === 'stop'
        ? await window.api.stopService(name)
        : await window.api.startService(name);
      this.showNotification(
        result.success
          ? t(action === 'stop' ? 'serviceStopped' : 'serviceStarted', { service: name })
          : t('failed', { error: result.error }),
        result.success ? 'success' : 'error'
      );
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('serviceActionFailed', { error: error.message }), 'error');
    } finally {
      this.finishAction(actionKey);
    }
  }
};
