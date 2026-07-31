// Enhanced GUI renderer: data views, profiles, and custom mode.
// All visual preferences (theme/density/effects/font/zoom) live in appearance.js,
// and the System Monitor lives in gui-monitor.js.
import { escapeHtml, updateHtml } from '../gui-dom.js';
import { t } from '../i18n.js';
import {
  canonicalProcessName, KILLABLE_PROCESS_NAMES
} from '../../shared/tuning/process-policy.js';
import { parseActionResult, type NoticeLevel, type RendererProcess, type RendererService } from '../renderer-contracts.js';
import type { RendererApi } from '../renderer-api.js';

interface CustomModeMethods {
  toggleCustomMode(): void;
  renderCustomModePicker(): void;
  attachCustomListeners(): void;
  applyCustomConfig(): Promise<void>;
}

interface CustomModeHost {
  customMode: boolean;
  readonly services: readonly RendererService[];
  readonly processes: readonly RendererProcess[];
  customAbort: AbortController | null;
  readonly api: RendererApi;
  applyProfile(profileKey: string): Promise<void>;
  loadActiveProfile(): Promise<void>;
  reloadData(): Promise<unknown>;
  showNotification(message: string, type?: NoticeLevel): unknown;
}

export const customModeMixin: CustomModeMethods & ThisType<CustomModeHost & CustomModeMethods> = {
  toggleCustomMode() {
    this.customMode = !this.customMode;
    const btn = document.getElementById('custom-toggle');
    btn?.classList.toggle('active', this.customMode);
    btn?.setAttribute('aria-expanded', String(this.customMode));

    if (this.customMode) {
      const controls = document.getElementById('custom-controls');
      if (controls) controls.style.display = 'block';
      this.renderCustomModePicker();
    } else {
      const controls = document.getElementById('custom-controls');
      if (controls) controls.style.display = 'none';
    }
  },
  renderCustomModePicker() {
    const controls = document.getElementById('custom-controls');
    if (!controls) return;
    const serviceOptions = this.services.map((s) => `
      <label class="custom-checkbox">
        <input type="checkbox" data-custom-service="${escapeHtml(s.name)}">
        ${escapeHtml(s.name)}${s.safe ? '' : ` <span class="caution-badge">⚠ ${t('caution')}</span>`}
      </label>
    `).join('') || `<p class="custom-empty">${t('noServices')}</p>`;

    const processNames = [...new Set(this.processes
      .map(p => canonicalProcessName(p.name))
      .filter(name => KILLABLE_PROCESS_NAMES.includes(name)))].slice(0, 30);
    const processOptions = processNames.map((name) => `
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
      if (!(btn instanceof HTMLElement)) return;
      btn.addEventListener('click', (event) => {
        const current = event.currentTarget;
        if (!(current instanceof HTMLElement)) return;
        const mode = current.dataset.mode;
        if (mode) this.applyProfile(mode);
      }, { signal });
    });

    document.getElementById('apply-custom-btn')?.addEventListener('click', () => {
      this.applyCustomConfig();
    }, { signal });
  },
  async applyCustomConfig() {
    const services = Array.from(document.querySelectorAll('[data-custom-service]:checked'))
      .flatMap((element) => element instanceof HTMLElement && element.dataset.customService
        ? [element.dataset.customService]
        : []);
    const processes = Array.from(document.querySelectorAll('[data-custom-process]:checked'))
      .flatMap((element) => element instanceof HTMLElement && element.dataset.customProcess
        ? [element.dataset.customProcess]
        : []);
    const governorPerf = document.getElementById('custom-governor-perf');
    const turbo = document.getElementById('custom-turbo');
    const swappinessHigh = document.getElementById('custom-swappiness-high');

    const customProfile = {
      services,
      processes,
      settings: {
        cpuGovernor: governorPerf instanceof HTMLInputElement && governorPerf.checked ? 'performance' : 'schedutil',
        turbo: turbo instanceof HTMLInputElement && turbo.checked,
        swappiness: swappinessHigh instanceof HTMLInputElement && swappinessHigh.checked ? 100 : 60,
      }
    };

    try {
      const result = parseActionResult(await this.api.applyProfile(customProfile, 'custom'));
      const message = result.success
        ? t('customApplied')
        : t('profileIssues', { issues: (result.warnings || [result.error]).filter(Boolean).join(', ') });
      this.showNotification(message, result.success ? 'success' : 'error');
      await this.loadActiveProfile();
      await this.reloadData();
    } catch (error) {
      this.showNotification(t('customProfileFailed', { error: error instanceof Error ? error.message : String(error) }), 'error');
    }
  }
};

export type { CustomModeMethods };
