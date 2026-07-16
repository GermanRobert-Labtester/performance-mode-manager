// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';
import {
  canonicalProcessName, KILLABLE_PROCESS_NAMES
} from '../../shared/tuning/process-policy.js';

export const customModeMixin = {
  toggleCustomMode() {
    this.customMode = !this.customMode;
    const btn = document.getElementById('custom-toggle');
    btn.classList.toggle('active', this.customMode);
    btn.setAttribute('aria-expanded', String(this.customMode));

    if (this.customMode) {
      document.getElementById('custom-controls').style.display = 'block';
      this.renderCustomModePicker();
    } else {
      document.getElementById('custom-controls').style.display = 'none';
    }
  },
  renderCustomModePicker() {
    const controls = document.getElementById('custom-controls');
    const serviceOptions = this.services.map(s => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-service="${escapeHtml(s.name)}">
        ${escapeHtml(s.name)}${s.safe ? '' : ` <span class="caution-badge">⚠ ${t('caution')}</span>`}
      </label>
    `).join('') || `<p class="custom-empty">${t('noServices')}</p>`;

    const processNames = [...new Set(this.processes
      .map(p => canonicalProcessName(p.name))
      .filter(name => KILLABLE_PROCESS_NAMES.includes(name)))].slice(0, 30);
    const processOptions = processNames.map(name => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-process="${escapeHtml(name)}">
        ${escapeHtml(name)}
      </label>
    `).join('') || `<p class="custom-empty">${t('noProcesses')}</p>`;

    const html = `
      <div class="custom-mode-header">
        <h3>${t('customConfiguration')}</h3>
        <p>${t('quickPreset')}</p>
        <div class="quick-modes">
          <button type="button" class="mode-btn" data-mode="extreme-power">
            <span class="icon">🔌</span>
            <span>${t('extremePower')}</span>
          </button>
          <button type="button" class="mode-btn" data-mode="extreme-performance">
            <span class="icon">⚡</span>
            <span>${t('extremePerformance')}</span>
          </button>
        </div>
      </div>
      <div class="custom-sections">
        <div class="custom-section">
          <h4>${t('servicesToStop')}</h4>
          <div id="custom-services" class="custom-list">${serviceOptions}</div>
        </div>
        <div class="custom-section">
          <h4>${t('processesToKill')}</h4>
          <div id="custom-processes" class="custom-list">${processOptions}</div>
        </div>
      </div>
      <div class="custom-section">
        <h4>${t('advancedSettings')}</h4>
        <div class="custom-list">
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-governor-perf"> ${t('cpuPerformance')}
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-turbo"> ${t('turbo')}
          </label>
          <label class="custom-checkbox">
            <input type="checkbox" id="custom-swappiness-high"> ${t('swappiness')}
          </label>
        </div>
      </div>
      <button type="button" class="apply-custom-btn" id="apply-custom-btn">${t('applyCustom')}</button>
    `;
    if (updateHtml(controls, html)) this.attachCustomListeners();
  },
  attachCustomListeners() {
    this.customAbort?.abort();
    this.customAbort = new AbortController();
    const { signal } = this.customAbort;
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.applyProfile(e.currentTarget.dataset.mode);
      }, { signal });
    });

    document.getElementById('apply-custom-btn')?.addEventListener('click', () => {
      this.applyCustomConfig();
    }, { signal });
  },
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

    try {
      const result = await window.api.applyProfile(customProfile, 'custom');
      const message = result.success
        ? t('customApplied')
        : t('profileIssues', { issues: (result.warnings || [result.error]).filter(Boolean).join(', ') });
      this.showNotification(message, result.success ? 'success' : 'error');
      await this.loadActiveProfile();
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('customProfileFailed', { error: error.message }), 'error');
    }
  }
};
