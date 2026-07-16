// AMD CPU/APU/GPU dashboard — RyzenAdj, amdgpu telemetry, ROCm, AGESA.
import { escapeHtml, loadingState } from './gui-dom.js';
import { formatBytes } from '../shared/format.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { getSliderMetadata, isDangerousValue, clampSliderValue } from '../shared/tuning/slider-metadata.js';

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-amd-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

export class AmdView {
  constructor({
    getAmdSnapshot,
    applyRyzenadjProfile,
    installRyzenadjService,
    applyAmdGpuDpmLevel,
    applyKernelParam,
    authenticateFresh,
    runBenchmark,
    notify,
  }) {
    this.getAmdSnapshot = getAmdSnapshot;
    this.applyRyzenadjProfile = applyRyzenadjProfile;
    this.installRyzenadjService = installRyzenadjService;
    this.applyAmdGpuDpmLevel = applyAmdGpuDpmLevel;
    this.applyKernelParam = applyKernelParam;
    this.authenticateFresh = authenticateFresh;
    this.runBenchmark = runBenchmark;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
    this.previewPower = null;
  }

  mount() {
    this.root = document.getElementById('amd-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
    this.root.addEventListener('input', (e) => this.onSliderInput(e), { signal: this.listeners.signal });
  }

  onSliderInput(e) {
    const slider = e.target.closest('[data-slider-preview]');
    if (!slider) return;
    const value = Number(slider.value);
    const meta = getSliderMetadata('gpuPowerPercent');
    slider.closest('.live-preview-slider')?.classList.toggle('is-preview', true);
    const hint = slider.parentElement?.querySelector('[data-slider-hint]');
    if (hint && meta) {
      hint.textContent = isDangerousValue(meta, value) ? t('sliderDangerous') : t('sliderSafe');
    }
    this.previewPower = value;
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.busy = false;
  }

  async onClick(e) {
    if (e.target.closest('[data-amd-refresh]')) {
      await this.refresh().catch(err => logWarn('AMD refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const btn = e.target.closest('[data-amd-action]');
    if (!btn) return;
    const action = btn.dataset.amdAction;
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      if (action === 'apply-profile') {
        const profileId = btn.dataset.profileId;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) {
          this.notify?.(t('amdAuthFailed'), 'warning');
          return;
        }
        const result = await this.applyRyzenadjProfile(profileId);
        this.notify?.(result?.success ? t('amdProfileApplied') : (result?.error || t('amdActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'apply-scenario') {
        const profileId = this.data?.scenario?.profileId;
        if (!profileId) return;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) {
          this.notify?.(t('amdAuthFailed'), 'warning');
          return;
        }
        const result = await this.applyRyzenadjProfile(profileId);
        this.notify?.(result?.success ? t('amdScenarioApplied') : (result?.error || t('amdActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'install-service') {
        const profileId = btn.dataset.profileId;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) {
          this.notify?.(t('amdAuthFailed'), 'warning');
          return;
        }
        const result = await this.installRyzenadjService(profileId);
        this.notify?.(result?.success ? t('amdServiceInstalled') : (result?.error || t('amdActionFailed')),
          result?.success ? 'success' : 'error');
      } else if (action === 'apply-pstate') {
        const mode = btn.dataset.mode;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) {
          this.notify?.(t('amdAuthFailed'), 'warning');
          return;
        }
        const result = await this.applyKernelParam('amd_pstate', mode);
        this.notify?.(result?.success ? t('amdPstateQueued') : (result?.error || t('amdActionFailed')),
          result?.success ? 'success' : 'error');
      } else if (action === 'preview-power-revert') {
        this.previewPower = null;
        this.render();
        this.notify?.(t('sliderReverted'), 'info');
      } else if (action === 'preview-power-apply') {
        this.notify?.(t('sliderPreviewApplied', { value: this.previewPower ?? '—' }), 'success');
      } else if (action === 'apply-dpm') {
        const card = btn.dataset.card;
        const level = btn.dataset.level;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) {
          this.notify?.(t('amdAuthFailed'), 'warning');
          return;
        }
        const result = await this.applyAmdGpuDpmLevel({ card, level });
        this.notify?.(result?.success ? t('amdDpmApplied') : (result?.error || t('amdActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'stress-test') {
        const result = await this.runBenchmark();
        this.notify?.(result?.available
          ? `${t('amdStressDone')}: ${result.score?.toFixed?.(0) ?? '—'} ops/s`
          : (result?.note || t('amdBenchmarkUnavailable')), result?.available ? 'success' : 'warning');
      }
    } catch (error) {
      logWarn('AMD action failed:', error);
      this.notify?.(t('amdActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('amdSampling'), { skeleton: true });
    try {
      this.data = await this.getAmdSnapshot();
    } catch (error) {
      logWarn('AMD fetch failed:', error);
      this.root.innerHTML = `${loadingState(t('amdFailed'), { error: true })}
        <button type="button" class="action-btn" data-amd-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  renderRyzenAdj() {
    const r = this.data?.ryzenadj;
    const info = r?.info;
    if (!r?.available) {
      return `<p class="monitor-hint">${escapeHtml(t('amdRyzenadjMissing'))}</p>`;
    }
    if (r.error) {
      return `<p class="monitor-hint">${escapeHtml(r.error)}</p>`;
    }
    const metrics = info?.rawAvailable ? `
      <p class="monitor-hint">STAPM ${info.stapmValueMw ?? '—'}/${info.stapmLimitMw ?? '—'} mW · Fast ${info.fastValueMw ?? '—'}/${info.fastLimitMw ?? '—'} mW · tCTL ${info.tctlValueC ?? '—'}/${info.tctlLimitC ?? '—'}°C</p>` : '';
    const profiles = Object.values(r.profiles ?? {}).map(profile => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(profile.label)}</span>
        <span class="item-description">${escapeHtml(profile.description)}</span>
        ${actionButton(t('amdApplyProfile'), 'apply-profile', `data-profile-id="${escapeHtml(profile.id)}"`)}
        ${actionButton(t('amdInstallService'), 'install-service', `data-profile-id="${escapeHtml(profile.id)}"`)}
      </div>`).join('');
    return `${metrics}<div class="services-list">${profiles}</div>`;
  }

  renderScenario() {
    const s = this.data?.scenario;
    if (!s) return '';
    return `<p class="monitor-hint">${escapeHtml(s.reason)} → <strong>${escapeHtml(s.profile?.label ?? s.profileId)}</strong></p>
      ${actionButton(t('amdApplyScenario'), 'apply-scenario')}`;
  }

  renderGpu() {
    const devices = this.data?.gpu?.devices ?? [];
    if (!devices.length) return `<p>${escapeHtml(t('amdNoGpu'))}</p>`;
    return devices.map(dev => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(dev.card)} · ${escapeHtml(dev.vbios ?? '—')}</span>
        <span class="item-description">
          ${dev.busyPercent ?? '—'}% · ${dev.powerW != null ? `${dev.powerW.toFixed(1)} W` : '—'}
          · edge ${dev.edgeTempC?.toFixed?.(0) ?? '—'}°C
          · VRAM ${dev.vramUsedBytes != null ? formatBytes(dev.vramUsedBytes) : '—'}
        </span>
        <span class="item-description">${escapeHtml(t('amdDpmLevel'))}: ${escapeHtml(dev.dpmLevel ?? '—')}</span>
        ${['auto', 'low', 'high'].map(level => actionButton(level, 'apply-dpm', `data-card="${escapeHtml(dev.card)}" data-level="${level}"`)).join(' ')}
        ${this.renderGpuPowerSlider(dev)}
      </div>`).join('');
  }

  renderGpuPowerSlider(dev) {
    const meta = getSliderMetadata('gpuPowerPercent');
    if (!meta) return '';
    const current = clampSliderValue(meta, this.previewPower ?? dev.powerLimitPercent ?? meta.default);
    return `
      <div class="live-preview-slider" data-live-preview>
        <label>${escapeHtml(t('amdGpuPowerPreview'))}
          <input type="range" data-slider-preview min="${meta.min}" max="${meta.max}" value="${current}" />
          <span>${current}%</span>
        </label>
        <span data-slider-hint>${escapeHtml(t('sliderSafe'))}</span>
        <div class="action-row">
          <button type="button" class="action-btn" data-amd-action="preview-power-apply">${escapeHtml(t('sliderApply'))}</button>
          <button type="button" class="action-btn" data-amd-action="preview-power-revert">${escapeHtml(t('sliderRevert'))}</button>
        </div>
      </div>`;
  }

  render() {
    if (!this.root || !this.data) return;
    const hw = this.data.hardware ?? {};
    const pstate = this.data.pstate ?? {};
    const fw = this.data.firmware ?? {};
    const rocm = this.data.rocm ?? {};
    const agesa = this.data.agesa ?? {};
    const ifabric = this.data.infinityFabric ?? {};
    const tools = this.data.tools ?? {};

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-amd-refresh>${escapeHtml(t('amdRefresh'))}</button>
        ${actionButton(t('amdStressTest'), 'stress-test')}
      </div>
      ${section(t('amdHardwareTitle'), `
        <p class="monitor-hint">${escapeHtml(hw.modelName || t('amdUnknownCpu'))} · ${escapeHtml(hw.family ?? '—')}${hw.apu ? ' APU' : ''}</p>`)}
      ${section(t('amdRyzenadjTitle'), this.renderRyzenAdj())}
      ${section(t('amdScenarioTitle'), this.renderScenario())}
      ${section(t('amdPstateTitle'), `
        <p class="monitor-hint">${escapeHtml(t('amdPstateCurrent'))}: ${escapeHtml(pstate.status ?? '—')} · boot ${escapeHtml(pstate.bootParam ?? '—')}</p>
        <div class="services-list">
          ${(pstate.modes ?? []).map(mode => `
            <div class="service-item">
              <span class="item-name">${escapeHtml(mode.label)}</span>
              <span class="item-description">${escapeHtml(mode.tradeoff)}</span>
              ${actionButton(t('amdApplyPstate'), 'apply-pstate', `data-mode="${escapeHtml(mode.id)}"`)}
            </div>`).join('')}
        </div>`)}
      ${section(t('amdGpuTitle'), this.renderGpu())}
      ${section(t('amdFirmwareTitle'), `
        <p class="monitor-hint">${fw.rebootRecommended ? escapeHtml(t('amdFirmwareReboot')) : escapeHtml(t('amdFirmwareOk'))}</p>
        <p class="monitor-hint">${escapeHtml(t('amdFirmwareLoaded'))}: ${(fw.loaded ?? []).slice(0, 6).map(name => escapeHtml(name)).join(', ') || '—'}</p>`)}
      ${section(t('amdRocmTitle'), `
        <p class="monitor-hint">${rocm.available
    ? `GPU ${rocm.parsed?.gpuUsePct ?? '—'}% · ${rocm.parsed?.powerW ?? '—'} W · VRAM ${rocm.parsed?.vramPct ?? '—'}%`
    : escapeHtml(rocm.note || t('amdRocmUnavailable'))}</p>`)}
      ${section(t('amdAgesaTitle'), `
        <p class="monitor-hint">${escapeHtml(agesa.version ?? t('amdUnknown'))} (${escapeHtml(agesa.source ?? '—')})</p>
        ${(agesa.issues ?? []).map(issue => `<p class="monitor-hint">${escapeHtml(issue.note)}</p>`).join('')}`)}
      ${section(t('amdIfTitle'), `
        <p class="monitor-hint">IF ${ifabric.infinityFabricMhz ?? '—'} MHz · MEM ${ifabric.memoryClockMhz ?? '—'} MHz · CCDs ${ifabric.ccds ?? '—'}</p>
        ${(ifabric.notes ?? []).map(note => `<p class="monitor-hint">${escapeHtml(note)}</p>`).join('')}`)}
      ${section(t('amdAdvancedTitle'), `
        <p class="monitor-hint">${escapeHtml(t('amdCurveOptimizer'))}: ${this.data.curveOptimizer?.available ? t('intelActive') : t('intelInactive')} — ${escapeHtml(this.data.curveOptimizer?.note ?? '')}</p>
        <p class="monitor-hint">amdctl: ${tools.amdctl ? t('dependenciesInstalled') : t('dependenciesNotInstalled')} · ryzen_smu: ${tools.ryzenSmu ? t('intelActive') : t('intelInactive')}</p>
        <p class="monitor-hint">${escapeHtml(this.data.amdctl?.note ?? '')}</p>`)}
    `;
    this.root.setAttribute('aria-busy', 'false');
  }
}