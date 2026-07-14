// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { PROFILES, SAFE_SERVICES, PROFILES_REQUIRING_CONFIRMATION } from '../shared/tuning/core-profiles.js';
import { DEFAULT_PROCESS_VIEW, PROCESS_VIEW_IDS } from '../shared/process-views.js';
import { AppearanceManager } from './appearance.js';
import { MonitorView } from './gui-monitor.js';
import { DiagnosticsView } from './gui-diagnostics.js';
import { renderProcessPanel, renderProcessModes } from './gui-processes.js';
import { escapeHtml } from './gui-dom.js';

const SEARCH_DEBOUNCE_MS = 150;
const STATS_POLL_INTERVAL_MS = 2000;
const PROCESS_VIEW_KEY = 'processView';

function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

function loadProcessView() {
  const saved = localStorage.getItem(PROCESS_VIEW_KEY);
  return PROCESS_VIEW_IDS.includes(saved) ? saved : DEFAULT_PROCESS_VIEW;
}

class GUIRenderer {
  constructor() {
    this.appearance = new AppearanceManager();
    this.customMode = false;
    this.services = [];
    this.processes = [];
    this.processView = loadProcessView();
    this.monitor = new MonitorView({
      getStats: () => window.api.getExtendedStats(),
      onKill: (pid) => this.killProcessById(pid),
      onProcessViewChange: (viewId) => this.syncProcessView(viewId, { skipMonitor: true })
    });
    this.diagnostics = new DiagnosticsView({
      getFindings: () => window.api.getDiagnosticFindings(),
      onApplyFix: (findingId) => this.applyDiagnosisFix(findingId)
    });
    this.appearance.init();
    this.monitor.mount();
    this.diagnostics.mount();
    this.setupEventListeners();
    this.reloadData();
  }

  setupEventListeners() {
    // Profile buttons (excludes the Custom Mode toggle, which only opens the custom panel)
    document.querySelectorAll('.profile-btn:not(#custom-toggle)').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.applyProfile(e.currentTarget.dataset.profile);
      });
    });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.switchTab(e.target.dataset.tab, e.target);
      });
    });

    // Custom mode toggle
    document.getElementById('custom-toggle')?.addEventListener('click', () => {
      this.toggleCustomMode();
    });

    // Search boxes (debounced — filtering re-walks the whole list)
    document.getElementById('service-search')?.addEventListener('input',
      debounce((e) => this.filterItems('.service-item', e.target.value), SEARCH_DEBOUNCE_MS));
    document.getElementById('process-search')?.addEventListener('input',
      debounce((e) => this.filterItems('.process-item', e.target.value), SEARCH_DEBOUNCE_MS));

    // One delegated listener per list instead of re-binding every action
    // button on each render.
    document.getElementById('services-list')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.action-btn');
      if (!btn) return;
      this.toggleService(btn.dataset.serviceName, btn.dataset.action);
    });
    document.getElementById('processes-list')?.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-process-view]');
      if (viewBtn) {
        this.setProcessView(viewBtn.dataset.processView);
        return;
      }
      const btn = e.target.closest('.action-btn');
      if (btn) this.killProcessById(btn.dataset.pid);
    });
    document.getElementById('process-modes')?.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-process-view]');
      if (viewBtn) this.setProcessView(viewBtn.dataset.processView);
    });
  }

  switchTab(tab, target) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
    target.classList.add('active');
    document.getElementById(tab).classList.add('active');
    if (tab === 'monitor') this.refreshMonitor();
    if (tab === 'diagnostics') this.refreshDiagnostics();
  }

  refreshMonitor() {
    return this.monitor.refresh();
  }

  refreshDiagnostics() {
    return this.diagnostics.refresh();
  }

  async applyDiagnosisFix(findingId) {
    const result = await window.api.applyDiagnosisFix(findingId);
    this.showNotification(
      result.success ? 'Fix applied' : `Failed: ${result.error}`,
      result.success ? 'success' : 'error'
    );
    await this.diagnostics.refresh();
    await this.reloadData();
  }

  toggleCustomMode() {
    this.customMode = !this.customMode;
    const btn = document.getElementById('custom-toggle');
    btn.classList.toggle('active', this.customMode);

    if (this.customMode) {
      document.getElementById('custom-controls').style.display = 'block';
      this.renderCustomModePicker();
    } else {
      document.getElementById('custom-controls').style.display = 'none';
    }
  }

  renderCustomModePicker() {
    const controls = document.getElementById('custom-controls');
    const serviceOptions = this.services.map(s => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-service="${escapeHtml(s.name)}">
        ${escapeHtml(s.name)}${s.safe ? '' : ' <span class="caution-badge">⚠ caution</span>'}
      </label>
    `).join('') || '<p class="custom-empty">No services loaded yet.</p>';

    const processOptions = [...new Set(this.processes.map(p => p.name))].slice(0, 30).map(name => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-process="${escapeHtml(name)}">
        ${escapeHtml(name)}
      </label>
    `).join('') || '<p class="custom-empty">No processes loaded yet.</p>';

    const html = `
      <div class="custom-mode-header">
        <h3>Custom Configuration</h3>
        <p>Start from a quick preset, then fine-tune below.</p>
        <div class="quick-modes">
          <button class="mode-btn" data-mode="extreme-power">
            <span class="icon">🔌</span>
            <span>Extreme Power</span>
          </button>
          <button class="mode-btn" data-mode="extreme-performance">
            <span class="icon">⚡</span>
            <span>Extreme Performance</span>
          </button>
        </div>
      </div>
      <div class="custom-sections">
        <div class="custom-section">
          <h4>Services to Stop</h4>
          <div id="custom-services" class="custom-list">${serviceOptions}</div>
        </div>
        <div class="custom-section">
          <h4>Processes to Kill</h4>
          <div id="custom-processes" class="custom-list">${processOptions}</div>
        </div>
      </div>
      <div class="custom-section">
        <h4>Advanced Settings</h4>
        <div class="custom-list">
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-governor-perf"> CPU Governor: Performance
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-turbo"> Enable Turbo Boost
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-swappiness-high"> Increase Swappiness to 100 (favor RAM over swap on low-memory systems)
          </label>
        </div>
      </div>
      <button class="apply-custom-btn" id="apply-custom-btn">Apply Custom Configuration</button>
    `;
    controls.innerHTML = html;
    this.attachCustomListeners();
  }

  attachCustomListeners() {
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.applyProfile(e.currentTarget.dataset.mode);
      });
    });

    document.getElementById('apply-custom-btn')?.addEventListener('click', () => {
      this.applyCustomConfig();
    });
  }

  async applyCustomConfig() {
    const services = Array.from(document.querySelectorAll('[data-custom-service]:checked'))
      .map(el => el.dataset.customService);
    const processes = Array.from(document.querySelectorAll('[data-custom-process]:checked'))
      .map(el => el.dataset.customProcess);
    const governorPerf = document.getElementById('custom-governor-perf')?.checked;
    const turbo = document.getElementById('custom-turbo')?.checked;
    const swappinessHigh = document.getElementById('custom-swappiness-high')?.checked;

    const customProfile = {
      services,
      processes,
      settings: {
        cpuGovernor: governorPerf ? 'performance' : 'schedutil',
        turbo: !!turbo,
        swappiness: swappinessHigh ? 100 : 60,
      }
    };

    const result = await window.api.applyProfile(customProfile, 'custom');
    const message = result.success
      ? 'Custom configuration applied!'
      : `Applied with issues: ${(result.warnings || [result.error]).filter(Boolean).join(', ')}`;
    this.showNotification(message, result.success ? 'success' : 'error');
    await this.reloadData();
  }

  confirmProfileApply(profileKey) {
    const confirmInfo = PROFILES_REQUIRING_CONFIRMATION[profileKey];
    if (!confirmInfo) return Promise.resolve(true);

    const profile = PROFILES[profileKey];
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'confirm-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');

      const actionsHtml = confirmInfo.actions.map(a => `<li>${escapeHtml(a)}</li>`).join('');
      const risksHtml = confirmInfo.risks?.length
        ? `<p class="confirm-risks"><strong>Please note:</strong></p><ul class="confirm-risks">${confirmInfo.risks.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
        : '';

      overlay.innerHTML = `
        <div class="confirm-dialog">
          <h3>${escapeHtml(confirmInfo.title || profile?.name || profileKey)}</h3>
          <p>${escapeHtml(confirmInfo.summary || 'This profile makes aggressive system changes.')}</p>
          <p><strong>What will happen:</strong></p>
          <ul>${actionsHtml}</ul>
          ${risksHtml}
          <div class="confirm-actions">
            <button type="button" class="confirm-btn" data-confirm-cancel>Cancel</button>
            <button type="button" class="confirm-btn confirm-btn-danger" data-confirm-apply>Apply Anyway</button>
          </div>
        </div>
      `;

      const cleanup = (confirmed) => {
        overlay.remove();
        resolve(confirmed);
      };

      overlay.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => cleanup(false));
      overlay.querySelector('[data-confirm-apply]')?.addEventListener('click', () => cleanup(true));
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) cleanup(false);
      });

      document.body.appendChild(overlay);
      overlay.querySelector('[data-confirm-apply]')?.focus();
    });
  }

  async applyProfile(profileKey) {
    const profile = PROFILES[profileKey];
    if (!profile) {
      console.error(`Unknown profile: ${profileKey}`);
      return;
    }

    const confirmed = await this.confirmProfileApply(profileKey);
    if (!confirmed) {
      this.showNotification('Profile application cancelled', 'info');
      return;
    }

    document.querySelectorAll('.profile-btn').forEach(b => b.classList.remove('active'));
    const btn = document.querySelector(`[data-profile="${profileKey}"]`);
    if (btn) {
      btn.classList.add('active');
    }

    const result = await window.api.applyProfile(profile, profileKey);
    const message = result.success
      ? 'Profile applied!'
      : `Profile applied with issues: ${(result.warnings || [result.error]).filter(Boolean).join(', ')}`;
    this.showNotification(message, result.success ? 'success' : 'error');

    await this.reloadData();
  }

  filterItems(selector, query) {
    const needle = query.toLowerCase();
    document.querySelectorAll(selector).forEach(item => {
      item.style.display = item.textContent.toLowerCase().includes(needle) ? '' : 'none';
    });
  }

  syncProcessView(viewId, { skipMonitor = false } = {}) {
    if (!PROCESS_VIEW_IDS.includes(viewId)) return;
    this.processView = viewId;
    localStorage.setItem(PROCESS_VIEW_KEY, viewId);
    this.renderProcesses();
    if (!skipMonitor) {
      this.monitor.setProcessView(viewId);
    }
  }

  setProcessView(viewId) {
    this.syncProcessView(viewId);
  }

  showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => notification.remove(), 3000);
  }

  async reloadData() {
    const [services, processes] = await Promise.all([
      window.api.getServices(),
      window.api.getProcesses()
    ]);
    this.services = services;
    this.processes = processes;
    this.renderServices();
    this.renderProcesses();
  }

  renderServices() {
    const container = document.getElementById('services-list');
    if (!container) return;

    if (this.services.length === 0) {
      container.innerHTML = '<div class="loading">No matching services found</div>';
      return;
    }

    container.innerHTML = this.services.map(service => {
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
          <p><em>Click for full details</em></p>
        </div>
      `;

      return `
      <div class="service-item${isSafe ? '' : ' service-item-caution'}" data-service-name="${escapeHtml(service.name)}">
        ${tooltipContent}
        <div class="service-item-header">
          <div class="item-info">
            <span class="item-name">
              ${escapeHtml(service.name)}
              ${!isSafe ? '<span class="caution-badge" title="May conflict with other power tools or reduce security">⚠ caution</span>' : ''}
              ${fedoraBadge}
              <span class="info-icon" title="Click for detailed Fedora/Linux information">ℹ️</span>
            </span>
            <span class="item-description">
              ${escapeHtml(service.description || '')}
              ${impactBadge}
            </span>
          </div>
          <div class="service-item-actions">
            <span class="status-badge ${service.active ? 'active' : 'inactive'}">
              ${service.active ? 'Active' : 'Inactive'}
            </span>
            <button class="action-btn ${service.active ? 'stop' : 'start'}" 
                    data-action="${service.active ? 'stop' : 'start'}" 
                    data-service-name="${escapeHtml(service.name)}">
              ${service.active ? 'Stop' : 'Start'}
            </button>
          </div>
        </div>
      </div>
    `;
    }).join('');

    // Add event listeners for info icons and smart tooltips
    this.setupServiceInfoListeners();
    this.setupSmartTooltips();
  }

  setupSmartTooltips() {
    // Get user preference for tooltip behavior (default: smart positioning)
    const smartPositioning = localStorage.getItem('tooltipSmartPositioning') !== 'false';
    const overlayMode = localStorage.getItem('tooltipOverlayMode') === 'true';

    // Store references to all tooltips
    this.tooltips = {};
    document.querySelectorAll('.service-tooltip').forEach(tooltip => {
      const serviceName = tooltip.dataset.tooltipFor;
      this.tooltips[serviceName] = tooltip;
    });

    // Add hover listeners to service items
    document.querySelectorAll('.service-item').forEach(item => {
      const serviceName = item.dataset.serviceName;
      const tooltip = this.tooltips[serviceName];
      if (!tooltip) return;

      item.addEventListener('mouseenter', () => {
        if (smartPositioning) {
          this.positionTooltipSmart(item, tooltip, overlayMode);
        } else {
          // Simple positioning (bottom by default)
          tooltip.classList.add('bottom', 'visible');
          tooltip.classList.remove('top', 'smart-overlay');
        }
      });

      item.addEventListener('mouseleave', () => {
        tooltip.classList.remove('visible', 'bottom', 'top', 'smart-overlay');
      });
    });

    // Add settings to appearance manager if available
    if (this.appearance && this.appearance.addSetting) {
      this.appearance.addSetting({
        id: 'tooltipSmartPositioning',
        type: 'toggle',
        label: 'Smart Tooltip Positioning',
        description: 'Automatically flip tooltips when near screen edges',
        defaultValue: true,
        onChange: (value) => {
          localStorage.setItem('tooltipSmartPositioning', value);
          // Re-apply tooltips with new setting
          document.querySelectorAll('.service-tooltip.visible').forEach(t => {
            t.classList.remove('visible');
          });
        }
      });

      this.appearance.addSetting({
        id: 'tooltipOverlayMode',
        type: 'toggle',
        label: 'Overlay Mode',
        description: 'Show tooltips on top of all content when near edges',
        defaultValue: false,
        onChange: (value) => {
          localStorage.setItem('tooltipOverlayMode', value);
        }
      });
    }
  }

  positionTooltipSmart(item, tooltip, overlayMode) {
    const itemRect = item.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    // Calculate available space
    const spaceAbove = itemRect.top;
    const spaceBelow = viewportHeight - itemRect.bottom;
    const spaceOnLeft = itemRect.left;
    const spaceOnRight = viewportWidth - itemRect.right;

    // Determine best position
    let position = 'bottom'; // default
    let useOverlay = false;

    // Check if tooltip would go off-screen at bottom
    if (spaceBelow < tooltipRect.height && spaceAbove >= tooltipRect.height) {
      position = 'top';
    } else if (spaceBelow < tooltipRect.height && spaceAbove < tooltipRect.height) {
      // Not enough space above or below - use overlay or adjust width
      if (overlayMode) {
        useOverlay = true;
        position = spaceAbove > spaceBelow ? 'top' : 'bottom';
      } else {
        // Reduce tooltip width to fit
        tooltip.style.maxWidth = `${itemRect.width}px`;
        position = spaceAbove > spaceBelow ? 'top' : 'bottom';
      }
    }

    // Check horizontal space
    if (tooltipRect.width > viewportWidth * 0.8) {
      tooltip.style.maxWidth = `${Math.min(itemRect.width, viewportWidth * 0.8)}px`;
    }

    // Apply positioning
    tooltip.classList.remove('bottom', 'top', 'smart-overlay');
    
    if (useOverlay) {
      tooltip.classList.add('smart-overlay');
      // Position near mouse cursor
      const centerX = itemRect.left + itemRect.width / 2;
      tooltip.style.left = `${centerX}px`;
      tooltip.style.top = position === 'top' 
        ? `${itemRect.top - 10}px` 
        : `${itemRect.bottom + 10}px`;
    } else {
      tooltip.classList.add(position);
    }

    tooltip.classList.add('visible');
  }

  setupServiceInfoListeners() {
    // Add detailed info panel to body if not exists
    if (!document.getElementById('service-detail-panel')) {
      const panel = document.createElement('div');
      panel.id = 'service-detail-panel';
      panel.className = 'service-detail-panel';
      panel.innerHTML = `
        <div class="service-detail-header">
          <h3 class="service-detail-title">Service Details</h3>
          <button class="service-detail-close" id="close-service-detail">×</button>
        </div>
        <div class="service-detail-content" id="service-detail-content"></div>
      `;
      document.body.appendChild(panel);
    }

    // Close button event
    document.getElementById('close-service-detail')?.addEventListener('click', () => {
      document.getElementById('service-detail-panel').classList.remove('visible');
    });

    // Click outside to close
    document.getElementById('service-detail-panel')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        e.currentTarget.classList.remove('visible');
      }
    });

    // Info icon click handlers
    document.querySelectorAll('.info-icon').forEach(icon => {
      icon.addEventListener('click', (e) => {
        e.stopPropagation();
        const serviceItem = e.target.closest('.service-item');
        const serviceName = serviceItem.dataset.serviceName;
        this.showServiceDetails(serviceName);
      });
    });

    // Service item click for details
    document.querySelectorAll('.service-item').forEach(item => {
      item.addEventListener('click', (e) => {
        // Don't trigger if clicking on action buttons
        if (e.target.closest('.action-btn')) return;
        
        const serviceName = item.dataset.serviceName;
        this.showServiceDetails(serviceName);
      });
    });
  }

  showServiceDetails(serviceName) {
    const service = this.services.find(s => s.name === serviceName);
    if (!service) return;

    const serviceInfo = SAFE_SERVICES[serviceName] || {};
    const panel = document.getElementById('service-detail-panel');
    const content = document.getElementById('service-detail-content');

    // Fedora-specific usage information
    const fedoraUsage = this.getFedoraUsageInfo(serviceName);
    
    content.innerHTML = `
      <div class="service-detail-section">
        <h4>📋 Overview</h4>
        <p><strong>${escapeHtml(serviceName)}</strong> ${serviceInfo.what || ''}</p>
        ${service.description ? `<p>${escapeHtml(service.description)}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🎯 Impact & Safety</h4>
        <p><strong>Impact:</strong> <span class="impact-indicator impact-${(serviceInfo.impact || 'unknown').toLowerCase()}">${serviceInfo.impact || 'Unknown'} Impact</span></p>
        <p><strong>Power Usage:</strong> ${serviceInfo.power || 'Not specified'}</p>
        <p><strong>Safety:</strong> ${service.safe !== false ? '✅ Safe to modify' : '⚠️ Use with caution'}</p>
        ${service.safe === false ? `<p class="caution-text">${serviceInfo.what || 'This service may conflict with other power management tools or reduce system security.'}</p>` : ''}
      </div>

      <div class="service-detail-section">
        <h4>🐧 Fedora/Linux Specific Information</h4>
        ${fedoraUsage}
        <p><strong>Service Type:</strong> systemd service (${serviceName}.service)</p>
        <p><strong>Default State:</strong> ${service.active ? 'Enabled & Active' : 'Disabled or Inactive'}</p>
      </div>

      <div class="service-detail-section">
        <h4>💡 Common Usage Scenarios</h4>
        <ul>
          ${this.getUsageScenarios(serviceName).map(scenario => `<li>${scenario}</li>`).join('')}
        </ul>
      </div>

      <div class="service-detail-section">
        <h4>🔧 Management Commands</h4>
        <div class="usage-example">
          # Check status<br>
          systemctl status ${serviceName}.service<br><br>
          # Stop service<br>
          sudo systemctl stop ${serviceName}.service<br><br>
          # Start service  
          sudo systemctl start ${serviceName}.service<br><br>
          # Disable from startup<br>
          sudo systemctl disable ${serviceName}.service
        </div>
      </div>
    `;

    // Update title
    document.querySelector('.service-detail-title').textContent = serviceName;
    
    // Show panel
    panel.classList.add('visible');
  }

  getFedoraUsageInfo(serviceName) {
    const info = [];
    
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
        info.push('<p>Check service dependencies with: <code>systemctl list-dependencies ' + serviceName + '.service</code></p>');
    }
    
    return info.join('');
  }

  getUsageScenarios(serviceName) {
    const scenarios = [];
    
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
  renderProcesses() {
    const modes = document.getElementById('process-modes');
    if (modes) modes.innerHTML = renderProcessModes(this.processView);

    const container = document.getElementById('processes-list');
    if (!container) return;
    container.innerHTML = this.processes.length === 0
      ? '<div class="loading">No matching processes found</div>'
      : renderProcessPanel(this.processes, this.processView);
  }

  async toggleService(name, action) {
    const result = action === 'stop'
      ? await window.api.stopService(name)
      : await window.api.startService(name);
    this.showNotification(
      result.success ? `${name} ${action === 'stop' ? 'stopped' : 'started'}` : `Failed: ${result.error}`,
      result.success ? 'success' : 'error'
    );
    await this.reloadData();
  }

  async killProcessById(pid) {
    const result = await window.api.killProcess(pid);
    this.showNotification(
      result.success ? `Process ${pid} killed` : `Failed: ${result.error}`,
      result.success ? 'success' : 'error'
    );
    await this.reloadData();
    if (document.getElementById('monitor')?.classList.contains('active')) {
      await this.refreshMonitor();
    }
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.guiRenderer = new GUIRenderer();

  const pollStats = async () => {
    // Skip work while minimized/hidden; refresh instantly on return.
    if (document.hidden) return;
    try {
      updateStatsDisplay(await window.api.getSystemStats());
    } catch (e) {
      console.error('Failed to refresh system stats:', e);
    }
    // Only poll extended stats while the Monitor tab is actually visible —
    // per-core/disk/network reads are heavier than the base stats poll.
    if (document.getElementById('monitor')?.classList.contains('active')) {
      window.guiRenderer?.refreshMonitor();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollStats();
  });

  pollStats();
  setInterval(pollStats, STATS_POLL_INTERVAL_MS);
});

function setBar(selector, percent) {
  const el = document.querySelector(selector);
  if (el) el.style.width = `${Math.min(100, Math.max(0, percent))}%`;
}

function setText(selector, text) {
  const el = document.querySelector(selector);
  if (el) el.textContent = text;
}

function updateStatsDisplay(stats) {
  const cpu = stats?.cpu ?? 0;
  const ram = stats?.ram ?? 0;
  const gpu = stats?.gpu ?? 0;
  const power = stats?.power ?? 0;
  const temp = stats?.temp ?? 0;

  setBar('.cpu-bar', cpu);
  setText('.cpu-value', `${cpu.toFixed(0)}%`);
  setBar('.ram-bar', ram);
  setText('.ram-value', `${ram.toFixed(0)}%`);
  setBar('.gpu-bar', gpu);
  setText('.gpu-value', `${gpu.toFixed(0)}%`);

  // Power is only readable on battery-backed hardware; show n/a on desktops.
  setText('.power-value', power > 0 ? `${power.toFixed(1)}W` : 'n/a');
  setText('.temp-value', temp > 0 ? `${temp.toFixed(0)}°C` : 'n/a');
}
