import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import { formatBytes } from '../shared/format.js';
import { getSliderMetadata, isDangerousValue, clampSliderValue } from '../shared/tuning/slider-metadata.js';
import { actionButton, DPM_LEVELS } from './gui-amd-parse.js';
import type { AmdGpuDevice, AmdSnapshot } from './gui-amd-parse.js';

export function renderRyzenAdj(data: AmdSnapshot): string {
  const ryzenadj = data?.ryzenadj;
  if (!ryzenadj?.available) return `<p class="monitor-hint">${escapeHtml(t('amdRyzenadjMissing'))}</p>`;
  if (ryzenadj.error) return `<p class="monitor-hint">${escapeHtml(ryzenadj.error)}</p>`;
  const info = ryzenadj.info;
  const metrics = info?.rawAvailable ? `
      <p class="monitor-hint">STAPM ${info.stapmValueMw ?? '—'}/${info.stapmLimitMw ?? '—'} mW · Fast ${info.fastValueMw ?? '—'}/${info.fastLimitMw ?? '—'} mW · tCTL ${info.tctlValueC ?? '—'}/${info.tctlLimitC ?? '—'}°C</p>` : '';
  const profiles = ryzenadj.profiles.map(profile => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(profile.label)}</span>
        <span class="item-description">${escapeHtml(profile.description)}</span>
        ${actionButton(t('amdApplyProfile'), 'apply-profile', `data-profile-id="${profile.id}"`)}
        ${actionButton(t('amdInstallService'), 'install-service', `data-profile-id="${profile.id}"`)}
      </div>`).join('');
  return `${metrics}<div class="services-list">${profiles}</div>`;
}

export function renderScenario(data: AmdSnapshot): string {
  const scenario = data?.scenario;
  if (!scenario) return '';
  return `<p class="monitor-hint">${escapeHtml(scenario.reason)} → <strong>${escapeHtml(scenario.profileLabel)}</strong></p>
      ${actionButton(t('amdApplyScenario'), 'apply-scenario')}`;
}

export function renderGpuPowerSlider(
  device: AmdGpuDevice,
  previewPowerByCard: ReadonlyMap<string, number>,
): string {
  const metadata = getSliderMetadata('gpuPowerPercent');
  if (!metadata) return '';
  const preview = previewPowerByCard.get(device.card);
  const current = clampSliderValue(metadata, preview ?? device.powerLimitPercent ?? metadata.default);
  return `
      <div class="live-preview-slider${preview === undefined ? '' : ' is-preview'}" data-live-preview>
        <label>${escapeHtml(t('amdGpuPowerPreview'))}
          <input type="range" data-slider-preview data-card="${device.card}" min="${metadata.min}" max="${metadata.max}" value="${current}" />
          <span data-slider-value>${current}%</span>
        </label>
        <span data-slider-hint>${escapeHtml(isDangerousValue(metadata, current) ? t('sliderDangerous') : t('sliderSafe'))}</span>
        <div class="action-row">
          <button type="button" class="action-btn" data-amd-action="preview-power-apply" data-card="${device.card}" ${preview === undefined ? 'disabled' : ''}>${escapeHtml(t('sliderApply'))}</button>
          <button type="button" class="action-btn" data-amd-action="preview-power-revert" data-card="${device.card}">${escapeHtml(t('sliderRevert'))}</button>
        </div>
      </div>`;
}

export function renderGpu(
  data: AmdSnapshot,
  previewPowerByCard: ReadonlyMap<string, number> = new Map(),
): string {
  const devices = data?.gpu.devices ?? [];
  if (!devices.length) return `<p>${escapeHtml(t('amdNoGpu'))}</p>`;
  return devices.map(device => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(device.card)} · ${escapeHtml(device.vbios)}</span>
        <span class="item-description">
          ${device.busyPercent ?? '—'}% · ${device.powerW !== null ? `${device.powerW.toFixed(1)} W` : '—'}
          · edge ${device.edgeTempC?.toFixed(0) ?? '—'}°C
          · VRAM ${device.vramUsedBytes !== null ? formatBytes(device.vramUsedBytes) : '—'}
        </span>
        <span class="item-description">${escapeHtml(t('amdDpmLevel'))}: ${escapeHtml(device.dpmLevel)}</span>
        ${DPM_LEVELS.map(level => actionButton(level, 'apply-dpm', `data-card="${device.card}" data-level="${level}"`)).join(' ')}
        ${renderGpuPowerSlider(device, previewPowerByCard)}
      </div>`).join('');
}

export function renderAmdHtml(
  data: AmdSnapshot,
  previewPowerByCard: ReadonlyMap<string, number> = new Map(),
): string {
  return `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-amd-refresh>${escapeHtml(t('amdRefresh'))}</button>
        ${actionButton(t('amdStressTest'), 'stress-test')}
      </div>
      ${section(t('amdHardwareTitle'), `
        <p class="monitor-hint">${escapeHtml(data.hardware.modelName || t('amdUnknownCpu'))} · ${escapeHtml(data.hardware.family)}${data.hardware.apu ? ' APU' : ''}</p>`)}
      ${section(t('amdRyzenadjTitle'), renderRyzenAdj(data))}
      ${section(t('amdScenarioTitle'), renderScenario(data))}
      ${section(t('amdPstateTitle'), `
        <p class="monitor-hint">${escapeHtml(t('amdPstateCurrent'))}: ${escapeHtml(data.pstate.status)} · boot ${escapeHtml(data.pstate.bootParam)}</p>
        <div class="services-list">
          ${data.pstate.modes.map(mode => `
            <div class="service-item">
              <span class="item-name">${escapeHtml(mode.label)}</span>
              <span class="item-description">${escapeHtml(mode.tradeoff)}</span>
              ${actionButton(t('amdApplyPstate'), 'apply-pstate', `data-mode="${mode.id}"`)}
            </div>`).join('')}
        </div>`)}
      ${section(t('amdGpuTitle'), renderGpu(data, previewPowerByCard))}
      ${section(t('amdFirmwareTitle'), `
        <p class="monitor-hint">${escapeHtml(data.firmware.rebootRecommended ? t('amdFirmwareReboot') : t('amdFirmwareOk'))}</p>
        <p class="monitor-hint">${escapeHtml(t('amdFirmwareLoaded'))}: ${data.firmware.loaded.slice(0, 6).map(name => escapeHtml(name)).join(', ') || '—'}</p>`)}
      ${section(t('amdRocmTitle'), `
        <p class="monitor-hint">${data.rocm.available
          ? `GPU ${data.rocm.parsed?.gpuUsePct ?? '—'}% · ${data.rocm.parsed?.powerW ?? '—'} W · VRAM ${data.rocm.parsed?.vramPct ?? '—'}%`
          : escapeHtml(data.rocm.note || t('amdRocmUnavailable'))}</p>`)}
      ${section(t('amdAgesaTitle'), `
        <p class="monitor-hint">${escapeHtml(data.agesa.version || t('amdUnknown'))} (${escapeHtml(data.agesa.source)})</p>
        ${data.agesa.issues.map(issue => `<p class="monitor-hint">${escapeHtml(issue.note)}</p>`).join('')}`)}
      ${section(t('amdIfTitle'), `
        <p class="monitor-hint">IF ${data.infinityFabric.infinityFabricMhz ?? '—'} MHz · MEM ${data.infinityFabric.memoryClockMhz ?? '—'} MHz · CCDs ${data.infinityFabric.ccds ?? '—'}</p>
        ${data.infinityFabric.notes.map(note => `<p class="monitor-hint">${escapeHtml(note)}</p>`).join('')}`)}
      ${section(t('amdAdvancedTitle'), `
        <p class="monitor-hint">${escapeHtml(t('amdCurveOptimizer'))}: ${data.curveOptimizer.available ? t('intelActive') : t('intelInactive')} — ${escapeHtml(data.curveOptimizer.note)}</p>
        <p class="monitor-hint">amdctl: ${data.tools.amdctl ? t('dependenciesInstalled') : t('dependenciesNotInstalled')} · ryzen_smu: ${data.tools.ryzenSmu ? t('intelActive') : t('intelInactive')}</p>
        <p class="monitor-hint">${escapeHtml(data.amdctl.note)}</p>`)}
    `;
}
