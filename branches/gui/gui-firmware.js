// Unified firmware update dashboard + laptop/tower platform controls.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { buildProgressView, formatProgressBar } from '../shared/ui/progress.js';

function actionButton(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-fw-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

export class FirmwareView {
  constructor({
    getFirmwareSnapshot,
    setFirmwarePolicy,
    stageFirmwareUpdates,
    clearFirmwareStaging,
    enableFwupdRefresh,
    captureFirmwareValidation,
    setBatteryChargeThreshold,
    applyFirmwareUpdate,
    authenticateFresh,
    notify,
  }) {
    this.getFirmwareSnapshot = getFirmwareSnapshot;
    this.setFirmwarePolicy = setFirmwarePolicy;
    this.stageFirmwareUpdates = stageFirmwareUpdates;
    this.clearFirmwareStaging = clearFirmwareStaging;
    this.enableFwupdRefresh = enableFwupdRefresh;
    this.captureFirmwareValidation = captureFirmwareValidation;
    this.setBatteryChargeThreshold = setBatteryChargeThreshold;
    this.applyFirmwareUpdate = applyFirmwareUpdate;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
    this.progress = null;
    this.progressStartedAt = 0;
    this.progressTimer = null;
  }

  mount() {
    this.root = document.getElementById('firmware-content');
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
  }

  destroy() {
    this.clearProgressTimer();
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.progress = null;
  }

  clearProgressTimer() {
    if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  startProgress(description) {
    this.clearProgressTimer();
    this.progressStartedAt = Date.now();
    this.progress = buildProgressView({
      description,
      step: 1,
      totalSteps: 3,
      startedAt: this.progressStartedAt,
    });
    this.progressTimer = setInterval(() => {
      if (!this.progress) return;
      const elapsed = Date.now() - this.progressStartedAt;
      const step = elapsed < 400 ? 1 : elapsed < 1200 ? 2 : 3;
      this.progress = buildProgressView({
        description: this.progress.description,
        step,
        totalSteps: 3,
        startedAt: this.progressStartedAt,
      });
      this.renderProgressBanner();
    }, 200);
    this.renderProgressBanner();
  }

  renderProgressBanner() {
    const el = this.root?.querySelector('[data-fw-progress]');
    if (!el) return;
    if (!this.progress) {
      el.innerHTML = '';
      el.hidden = true;
      return;
    }
    const p = this.progress;
    const bar = formatProgressBar(p.fraction, 24);
    const eta = p.etaMs != null ? `${Math.ceil(p.etaMs / 1000)}s` : '—';
    const reduced = document.body?.getAttribute('data-effects') === 'reduced';
    const spinner = p.indeterminate && !reduced
      ? '<span class="progress-spinner" aria-hidden="true">⟳</span>'
      : '';
    el.hidden = false;
    el.innerHTML = `
      <div class="progress-banner-row">
        <span class="progress-description" style="color: var(${p.token})">${escapeHtml(p.description)}</span>
        ${p.stepLabel ? `<span class="progress-step">${escapeHtml(p.stepLabel)}</span>` : ''}
      </div>
      <pre class="progress-bar-line" aria-label="Progress">${bar}</pre>
      <div class="progress-banner-meta">
        <span>ETA ${escapeHtml(eta)}</span>
        ${spinner}
      </div>`;
  }

  async onClick(e) {
    if (e.target.closest('[data-fw-refresh]')) {
      await this.refresh().catch(err => logWarn('Firmware refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const btn = e.target.closest('[data-fw-action]');
    if (!btn) return;
    const action = btn.dataset.fwAction;
    this.busy = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      if (action === 'enable-refresh') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('fwAuthFailed'), 'warning'); return; }
        const result = await this.enableFwupdRefresh();
        this.notify?.(result?.success ? t('fwRefreshEnabled') : (result?.error || t('fwActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      } else if (action === 'pre-validate') {
        await this.captureFirmwareValidation('pre');
        this.notify?.(t('fwPreSnapshot'), 'success');
        await this.refresh();
      } else if (action === 'post-validate') {
        await this.captureFirmwareValidation('post');
        this.notify?.(t('fwPostSnapshot'), 'success');
        await this.refresh();
      } else if (action === 'clear-staging') {
        await this.clearFirmwareStaging();
        this.notify?.(t('fwStagingCleared'), 'success');
        await this.refresh();
      } else if (action === 'stage-updates') {
        const ids = (this.data?.fwupd?.updates ?? []).map(u => u.id).filter(Boolean);
        if (!ids.length) { this.notify?.(t('fwNoUpdates'), 'warning'); return; }
        await this.stageFirmwareUpdates(ids);
        this.notify?.(t('fwStaged'), 'success');
        await this.refresh();
      } else if (action === 'set-policy') {
        const category = btn.dataset.category;
        const policy = btn.dataset.policy;
        const result = await this.setFirmwarePolicy(category, policy);
        if (result?.success) await this.refresh();
      } else if (action === 'apply-update') {
        const id = btn.dataset.deviceId;
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('fwAuthFailed'), 'warning'); return; }
        const result = await this.applyFirmwareUpdate(id);
        this.notify?.(result?.success ? t('fwUpdateStarted') : (result?.error || t('fwActionFailed')),
          result?.success ? 'success' : 'error');
      } else if (action === 'battery-threshold') {
        const value = Number(prompt(t('fwBatteryPrompt'), '80'));
        if (!Number.isFinite(value)) return;
        const result = await this.setBatteryChargeThreshold(value);
        this.notify?.(result?.success ? t('fwBatterySet') : (result?.error || t('fwActionFailed')),
          result?.success ? 'success' : 'error');
        if (result?.success) await this.refresh();
      }
    } catch (error) {
      logWarn('Firmware action failed:', error);
      this.notify?.(t('fwActionFailed'), 'error');
    } finally {
      this.busy = false;
      btn.removeAttribute('aria-busy');
    }
  }

  progressHtml() {
    return `<div class="progress-banner" data-fw-progress role="status" aria-live="polite"></div>`;
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.startProgress(t('fwSampling'));
    this.root.innerHTML = `${this.progressHtml()}${loadingState(t('fwSampling'), { skeleton: true })}`;
    try {
      this.data = await this.getFirmwareSnapshot();
      this.clearProgressTimer();
      this.progress = null;
      this.renderProgressBanner();
    } catch (error) {
      logWarn('Firmware fetch failed:', error);
      this.clearProgressTimer();
      this.progress = null;
      this.root.innerHTML = `${loadingState(t('fwFailed'), { error: true })}
        <button type="button" class="action-btn" data-fw-refresh>${escapeHtml(t('retry'))}</button>`;
      this.root.setAttribute('aria-busy', 'false');
      return;
    }
    this.render();
  }

  renderDevices() {
    const devices = (this.data?.devices ?? []).filter(d => d.internal || d.updatable).slice(0, 20);
    if (!devices.length) return `<p>${escapeHtml(t('fwNoDevices'))}</p>`;
    return devices.map(dev => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(dev.name)}</span>
        <span class="item-description">
          ${escapeHtml(dev.category)} · ${escapeHtml(dev.version ?? '—')}
          · ${escapeHtml(dev.policy?.action ?? 'notify')} (${escapeHtml(dev.risk)})
        </span>
      </div>`).join('');
  }

  renderUpdates() {
    const updates = this.data?.fwupd?.updates ?? [];
    if (!updates.length) return `<p>${escapeHtml(t('fwNoUpdates'))}</p>`;
    return updates.map(up => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(up.updateName ?? up.name)}</span>
        <span class="item-description">${escapeHtml(up.updateVersion ?? '—')} · ${escapeHtml(up.category)}</span>
        ${actionButton(t('fwApplyUpdate'), 'apply-update', `data-device-id="${escapeHtml(up.id)}"`)}
      </div>`).join('');
  }

  renderPolicies() {
    const policies = this.data?.policies ?? {};
    return Object.entries(policies).map(([category, action]) => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(category)}</span>
        <span class="item-description">${escapeHtml(action)}</span>
        ${['auto', 'notify', 'confirm', 'never'].map(p => actionButton(p, 'set-policy', `data-category="${escapeHtml(category)}" data-policy="${p}"`)).join(' ')}
      </div>`).join('');
  }

  render() {
    if (!this.root || !this.data) return;
    const timer = this.data.fwupd?.refreshTimer;
    const staging = this.data.staging?.queue ?? [];
    const oem = this.data.oem ?? {};
    const nvidia = this.data.nvidia ?? {};
    const platform = this.data.platform ?? {};
    const adaptive = platform.adaptive ?? {};
    const battery = platform.battery?.supplies?.[0];
    const validation = this.data.validation;
    const dockPeriph = this.data.dockPeripheral ?? {};
    const hybrid = platform.hybrid ?? {};
    const pciLinks = platform.pci?.links ?? [];
    const degradedPcie = pciLinks.filter(l => l.degraded);
    const fans = platform.fans?.fans ?? [];

    this.root.innerHTML = `
      ${this.progressHtml()}
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-fw-refresh>${escapeHtml(t('fwRefresh'))}</button>
        ${actionButton(t('fwEnableRefreshTimer'), 'enable-refresh')}
        ${actionButton(t('fwStageUpdates'), 'stage-updates')}
        ${actionButton(t('fwClearStaging'), 'clear-staging')}
        ${actionButton(t('fwPreValidate'), 'pre-validate')}
        ${actionButton(t('fwPostValidate'), 'post-validate')}
      </div>
      ${section(t('fwDashboardTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwRefreshTimer'))}: ${timer?.enabled ? t('intelActive') : t('intelInactive')}</p>
        <div class="services-list">${this.renderDevices()}</div>
        <h4>${escapeHtml(t('fwUpdatesTitle'))}</h4>
        <div class="services-list">${this.renderUpdates()}</div>`)}
      ${section(t('fwPolicyTitle'), `<div class="services-list">${this.renderPolicies()}</div>`)}
      ${section(t('fwStagingTitle'), `
        <p class="monitor-hint">${staging.length} ${escapeHtml(t('fwQueued'))}</p>
        ${staging.slice(0, 5).map(s => `<p class="monitor-hint">${escapeHtml(s.name)} (${escapeHtml(s.category)})</p>`).join('')}`)}
      ${section(t('fwOemTitle'), `
        <p class="monitor-hint">${escapeHtml(oem.dmi?.product_name ?? '—')} · LVFS BIOS ${escapeHtml(oem.lvfsBiosVersion ?? '—')}</p>
        ${oem.channel?.supportUrl ? `<p class="monitor-hint"><a href="${escapeHtml(oem.channel.supportUrl)}" target="_blank" rel="noopener">${escapeHtml(t('fwOemLink'))}</a></p>` : ''}
        <p class="monitor-hint">${escapeHtml(oem.channel?.note ?? '')}</p>`)}
      ${section(t('fwNvidiaTitle'), `
        <p class="monitor-hint">${nvidia.available
    ? `GSP ${nvidia.gsp?.gspVersion ?? '—'} · VBIOS ${nvidia.vbios ?? '—'}`
    : escapeHtml(nvidia.note || t('fwNvidiaAbsent'))}</p>
        ${nvidia.regressionsNote ? `<p class="monitor-hint">${escapeHtml(nvidia.regressionsNote)}</p>` : ''}`)}
      ${section(t('fwDockTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwDockCount'))}: ${(dockPeriph.dock ?? []).length} · ${escapeHtml(t('fwPeriphCount'))}: ${(dockPeriph.peripheral ?? []).length}</p>
        ${[...(dockPeriph.dock ?? []), ...(dockPeriph.peripheral ?? [])].slice(0, 6).map(d => `
          <p class="monitor-hint">${escapeHtml(d.name)} · ${escapeHtml(d.version ?? '—')} (${escapeHtml(d.category)})</p>`).join('') || `<p>${escapeHtml(t('fwNoDockDevices'))}</p>`}`)}
      ${section(t('fwHybridTitle'), `
        <p class="monitor-hint">${hybrid.hybridCapable ? escapeHtml(t('fwHybridActive')) : escapeHtml(t('fwHybridSingle'))}</p>
        <p class="monitor-hint">AMD ${hybrid.amdgpuCards?.length ?? 0} · NVIDIA ${hybrid.nvidiaPresent ? t('intelActive') : t('intelInactive')}${hybrid.primeOffload ? ` · PRIME ${escapeHtml(hybrid.primeOffload)}` : ''}</p>`)}
      ${section(t('fwPlatformTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwBattery'))}: ${battery?.capacityPercent ?? '—'}% · cycles ${battery?.cycleCount ?? '—'}${battery?.conservationMode != null ? ` · conservation ${battery.conservationMode ? 'on' : 'off'}` : ''}</p>
        ${actionButton(t('fwBatteryThreshold'), 'battery-threshold')}
        <p class="monitor-hint">${escapeHtml(t('fwAdaptive'))}: headroom ${adaptive.headroom?.headroomC?.toFixed?.(1) ?? '—'}°C · RyzenAdj ${adaptive.ryzenadjAvailable ? t('intelActive') : t('intelInactive')}</p>
        ${adaptive.ryzenadjError ? `<p class="monitor-hint">${escapeHtml(adaptive.ryzenadjError)}</p>` : ''}
        ${(adaptive.recommendedActions ?? []).slice(0, 3).map(a => `<p class="monitor-hint">→ ${escapeHtml(a.type)} ${escapeHtml(a.profileId ?? a.level ?? '')}</p>`).join('')}
        <p class="monitor-hint">PSU est. ${platform.psu?.totalW?.toFixed?.(0) ?? '—'} W (${platform.psu?.loadPct?.toFixed?.(0) ?? '—'}% · ${platform.psu?.efficiencyBand ?? '—'})</p>
        <p class="monitor-hint">${escapeHtml(t('fwPcieTitle'))}: ${pciLinks.map(l => `${escapeHtml(l.slot)} x${escapeHtml(l.currentWidth ?? '?')}/${escapeHtml(l.capWidth ?? '?')}`).join(', ') || '—'}</p>
        ${degradedPcie.length ? `<p class="monitor-hint">${escapeHtml(t('fwPcieDegraded'))}: ${degradedPcie.map(l => escapeHtml(l.slot)).join(', ')}</p>` : ''}
        <p class="monitor-hint">${escapeHtml(t('fwFansTitle'))}: ${fans.slice(0, 4).map(f => `${escapeHtml(f.name)}#${escapeHtml(f.fan)} ${escapeHtml(f.rpm)}rpm`).join(' · ') || '—'}</p>
        ${platform.fans?.designerNote ? `<p class="monitor-hint">${escapeHtml(platform.fans.designerNote)}</p>` : ''}
        ${validation?.available
    ? `<p class="monitor-hint">${escapeHtml(t('fwValidation'))}: pre ${validation.pre?.timestamp ? new Date(validation.pre.timestamp).toLocaleString() : '—'} · post ${validation.post?.timestamp ? new Date(validation.post.timestamp).toLocaleString() : '—'}</p>
        ${validation.regressions?.length
    ? `<p class="monitor-hint">${escapeHtml(t('fwRegression'))}: ${validation.regressions.map(r => r.type).join(', ')}</p>` : `<p class="monitor-hint">${escapeHtml(t('fwValidationOk'))}</p>`}` : ''}`)}
    `;
    this.root.setAttribute('aria-busy', 'false');
  }
}