// BLOAT-01: profile confirm + service-detail modals (GuiModalController).
import { PROFILES, PROFILES_REQUIRING_CONFIRMATION, SAFE_SERVICES } from '../../shared/tuning/core-profiles.js';
import { riskLevelFor, formatRiskLabel, riskCssVar } from '../../shared/ui/risk-levels.js';
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';
import { trapFocus } from '../a11y.js';
import { asRecord, stringList, textValue } from '../renderer-contracts.js';

export interface ModalHost {
  releaseServiceDetailFocus: (() => void) | null;
  serviceDetailOpener: Element | null;
  serviceDetailBound: boolean;
  readonly listeners: AbortController;
  readonly services: readonly { readonly name: string; readonly description?: string; readonly active?: boolean; readonly safe?: boolean }[];
}

export interface ModalMethods {
  confirmProfileApply(profileKey: string): Promise<boolean>;
  ensureServiceDetailPanel(): void;
  showServiceDetails(serviceName: string): void;
  closeServiceDetails(): void;
  getFedoraUsageInfo(serviceName: string): string;
  getUsageScenarios(serviceName: string): string[];
}

export const modalMixin: ModalMethods & ThisType<ModalHost & ModalMethods> = {
  confirmProfileApply(profileKey: string): Promise<boolean> {
    const confirmInfo = asRecord(Reflect.get(PROFILES_REQUIRING_CONFIRMATION, profileKey));
    if (!confirmInfo) return Promise.resolve(true);

    const profile = asRecord(Reflect.get(PROFILES, profileKey));
    return new Promise<boolean>(resolve => {
      const opener = document.activeElement;
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';

      const actions = stringList(confirmInfo.actions, 100, 1000);
      const risks = stringList(confirmInfo.risks, 100, 1000);
      const actionsHtml = actions.map((action: string) => `<li>${escapeHtml(action)}</li>`).join('');
      const risksHtml = risks.length
        ? `<p class="confirm-risks"><strong>${t('pleaseNote')}</strong></p><ul class="confirm-risks">${risks.map((riskItem: string) => `<li>${escapeHtml(riskItem)}</li>`).join('')}</ul>`
        : '';

      // The label is text and the colour merely reinforces it, so the risk
      // still reads on the monochrome, no-color and colour-blind-safe themes.
      const risk = riskLevelFor(profileKey);
      const riskHtml = `<p class="confirm-risk-badge" style="color:${riskCssVar(risk)}">${escapeHtml(formatRiskLabel(risk))}</p>`;

      overlay.innerHTML = `
        <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-summary" tabindex="-1">
          ${riskHtml}
          <h3 id="confirm-title">${escapeHtml(textValue(confirmInfo.title, 500) ?? textValue(profile?.name, 500) ?? profileKey)}</h3>
          <p id="confirm-summary">${escapeHtml(textValue(confirmInfo.summary, 2000) ?? 'This profile makes aggressive system changes.')}</p>
          <p><strong>${t('whatWillHappen')}</strong></p>
          <ul>${actionsHtml}</ul>
          ${risksHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-confirm-cancel>${t('cancel')}</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-confirm-apply>${t('applyAnyway')}</button>
          </div>
        </div>
      `;

      let releaseFocus = () => {};
      const cleanup = (confirmed: boolean): void => {
        releaseFocus();
        overlay.remove();
        resolve(confirmed);
      };

      overlay.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => cleanup(false));
      overlay.querySelector('[data-confirm-apply]')?.addEventListener('click', () => cleanup(true));
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) cleanup(false);
      });

      document.body.appendChild(overlay);
      const dialog = overlay.querySelector<HTMLElement>('.confirm-dialog');
      if (!dialog) {
        cleanup(false);
        return;
      }
      releaseFocus = trapFocus(dialog, () => cleanup(false), opener);
      overlay.querySelector<HTMLElement>('[data-confirm-apply]')?.focus();
    });
  },
  ensureServiceDetailPanel(): void {
    if (this.serviceDetailBound) return;
    if (!document.getElementById('service-detail-panel')) {
      const panel = document.createElement('div');
      panel.id = 'service-detail-panel';
      panel.className = 'service-detail-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.setAttribute('aria-labelledby', 'service-detail-title');
      panel.setAttribute('aria-describedby', 'service-detail-content');
      panel.setAttribute('aria-hidden', 'true');
      panel.inert = true;
      panel.tabIndex = -1;
      panel.innerHTML = `
        <div class="service-detail-header">
          <h3 class="service-detail-title" id="service-detail-title">${t('serviceDetails')}</h3>
          <button type="button" class="service-detail-close" id="close-service-detail" aria-label="${t('close')}">×</button>
        </div>
        <div class="service-detail-content" id="service-detail-content"></div>
      `;
      document.body.appendChild(panel);
    }

    const { signal } = this.listeners;
    document.getElementById('close-service-detail')?.addEventListener('click', () => this.closeServiceDetails(), { signal });
    document.getElementById('service-detail-panel')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeServiceDetails();
    }, { signal });
    this.serviceDetailBound = true;
  },

  showServiceDetails(serviceName: string): void {
    const service = this.services.find((s: { name: string }) => s.name === serviceName);
    if (!service) return;

    const rawServiceInfo: unknown = Reflect.get(SAFE_SERVICES, serviceName);
    const serviceInfo = asRecord(rawServiceInfo);
    const serviceWhat = textValue(serviceInfo?.what, 2000) ?? '';
    const serviceImpact = textValue(serviceInfo?.impact, 128) ?? 'Unknown';
    const servicePower = textValue(serviceInfo?.power, 128) ?? 'Not specified';
    const impactClass = serviceImpact.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'unknown';
    const panel = document.getElementById('service-detail-panel');
    const content = document.getElementById('service-detail-content');
    if (!panel || !content) return;

    // Fedora-specific usage information
    const fedoraUsage = this.getFedoraUsageInfo(serviceName);
    
    updateHtml(content, `
      <div class="service-detail-section">
        <h4>📋 Overview</h4>
        <p><strong>${escapeHtml(serviceName)}</strong> ${escapeHtml(serviceWhat)}</p>
        ${service.description ? `<p>${escapeHtml(service.description)}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🎯 Impact & Safety</h4>
        <p><strong>Impact:</strong> <span class="impact-indicator impact-${impactClass}">${escapeHtml(serviceImpact)} Impact</span></p>
        <p><strong>Power Usage:</strong> ${escapeHtml(servicePower)}</p>
        <p><strong>Safety:</strong> ${service.safe !== false ? '✅ Safe to modify' : '⚠️ Use with caution'}</p>
        ${service.safe === false ? `<p class="caution-text">${escapeHtml(serviceWhat || 'This service may conflict with other power management tools or reduce system security.')}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🐧 Fedora/Linux Specific Information</h4>
        ${fedoraUsage}
        <p><strong>Service Type:</strong> systemd service (${escapeHtml(serviceName)}.service)</p>
        <p><strong>Default State:</strong> ${service.active ? 'Enabled & Active' : 'Disabled or Inactive'}</p>
      </div>

      <div class="service-detail-section">
        <h4>💡 Common Usage Scenarios</h4>
        <ul>
          ${this.getUsageScenarios(serviceName).map(scenario => `<li>${escapeHtml(scenario)}</li>`).join('')}
        </ul>
      </div>

      <div class="service-detail-section">
        <h4>🔧 Management Commands</h4>
        <div class="usage-example">
          # Check status<br>
          systemctl status ${escapeHtml(serviceName)}.service<br><br>
          # Stop service<br>
          sudo systemctl stop ${escapeHtml(serviceName)}.service<br><br>
          # Start service  
          sudo systemctl start ${escapeHtml(serviceName)}.service<br><br>
          # Disable from startup<br>
          sudo systemctl disable ${escapeHtml(serviceName)}.service
        </div>
      </div>
    `);

    // Update title
    const title = document.querySelector<HTMLElement>('.service-detail-title');
    if (title) title.textContent = serviceName;
    
    // Show panel and keep focus inside it until the user closes it.
    this.serviceDetailOpener = document.activeElement;
    panel.setAttribute('aria-hidden', 'false');
    panel.inert = false;
    panel.classList.add('visible');
    this.releaseServiceDetailFocus?.();
    this.releaseServiceDetailFocus = trapFocus(panel, () => this.closeServiceDetails(), this.serviceDetailOpener);
    panel.querySelector<HTMLElement>('.service-detail-close')?.focus();
  },

  closeServiceDetails(): void {
    const panel = document.getElementById('service-detail-panel');
    if (!panel?.classList.contains('visible')) return;
    panel.classList.remove('visible');
    panel.setAttribute('aria-hidden', 'true');
    panel.inert = true;
    this.releaseServiceDetailFocus?.();
    this.releaseServiceDetailFocus = null;
  },

  getFedoraUsageInfo(serviceName: string): string {
    const info: string[] = [];
    
    switch (serviceName) {
      case 'bluetooth':
        info.push('<p><strong>Fedora Bluetooth Stack:</strong> Uses BlueZ for Bluetooth management. Safe to disable if you don\'t use Bluetooth devices.</p>');
        info.push('<p><strong>Dependencies:</strong> bluez, bluez-libs, bluez-cups</p>');
        break;
        
      case 'cups':
        info.push('<p><strong>Fedora Printing System:</strong> Common UNIX Printing System. Required for printer support.</p>');
        info.push('<p><strong>Dependencies:</strong> cups-libs, cups-filters, ghostscript</p>');
        break;
        
      case 'avahi-daemon':
        info.push('<p><strong>Fedora Zeroconf:</strong> Uses Avahi for mDNS/DNS-SD service discovery (Bonjour).</p>');
        info.push('<p><strong>Dependencies:</strong> avahi-libs, nss-mdns</p>');
        break;
        
      case 'ModemManager':
        info.push('<p><strong>Fedora Mobile Broadband:</strong> Manages WWAN modems and mobile broadband connections.</p>');
        info.push('<p><strong>Dependencies:</strong> libmbim, libqmi, Mobile Broadband Provider Info</p>');
        break;
        
      case 'irqbalance':
        info.push('<p><strong>Fedora IRQ Balancing:</strong> Distributes hardware interrupts across CPU cores for better performance.</p>');
        info.push('<p><strong>Recommended:</strong> Keep enabled on multi-core systems for optimal performance.</p>');
        break;
        
      case 'thermald':
        info.push('<p><strong>Fedora Thermal Daemon:</strong> Intel thermal monitoring and cooling daemon.</p>');
        info.push('<p><strong>Warning:</strong> Disabling may cause overheating on Intel-based laptops.</p>');
        break;
        
      case 'switcheroo-control':
        info.push('<p><strong>Fedora Hybrid Graphics:</strong> Manages switching between integrated and discrete GPUs.</p>');
        info.push('<p><strong>Note:</strong> Only relevant on laptops with hybrid GPU setups (Intel + NVIDIA/AMD).</p>');
        break;
        
      default:
        info.push('<p>Standard systemd service managed by Fedora.</p>');
        info.push(`<p>Check service dependencies with: <code>systemctl list-dependencies ${escapeHtml(serviceName)}.service</code></p>`);
    }
    
    return info.join('');
  },

  getUsageScenarios(serviceName: string): string[] {
    const scenarios: string[] = [];
    
    switch (serviceName) {
      case 'bluetooth':
        scenarios.push('Wireless headphones and speakers');
        scenarios.push('Bluetooth keyboards and mice');
        scenarios.push('File transfer between devices');
        scenarios.push('Bluetooth tethering');
        break;
        
      case 'cups':
        scenarios.push('Printing documents to local printers');
        scenarios.push('Network printer discovery');
        scenarios.push('PDF generation via virtual printers');
        scenarios.push('Scanner support');
        break;
        
      case 'avahi-daemon':
        scenarios.push('Automatic printer discovery on local network');
        scenarios.push('Finding other computers for file sharing');
        scenarios.push('Chromecast and AirPlay device discovery');
        scenarios.push('Local service advertising');
        break;
        
      case 'ModemManager':
        scenarios.push('Mobile broadband (4G/5G) connections');
        scenarios.push('USB tethering from smartphones');
        scenarios.push('SMS messaging via modem');
        scenarios.push('GPS location from cellular modems');
        break;
        
      case 'irqbalance':
        scenarios.push('Balancing network interrupt load across CPU cores');
        scenarios.push('Improving I/O performance on multi-core systems');
        scenarios.push('Reducing latency in real-time applications');
        scenarios.push('Optimizing server workloads');
        break;
        
      case 'thermald':
        scenarios.push('Preventing CPU overheating on laptops');
        scenarios.push('Automatic fan control');
        scenarios.push('Thermal throttling management');
        scenarios.push('Battery life optimization through temperature control');
        break;
        
      case 'switcheroo-control':
        scenarios.push('Switching between integrated and discrete GPUs');
        scenarios.push('Power saving by using integrated GPU');
        scenarios.push('Performance boost by using discrete GPU');
        scenarios.push('Hybrid graphics power management');
        break;
        
      default:
        scenarios.push('General system service management');
        scenarios.push('Background process execution');
        scenarios.push('System resource optimization');
    }
    
    return scenarios.length > 0 ? scenarios : ['General system service'];
  }

  // The same component the monitor's Split View uses, so the two can't drift.
  // Extracted: renderProcesses

  // Extracted: toggleService
};
