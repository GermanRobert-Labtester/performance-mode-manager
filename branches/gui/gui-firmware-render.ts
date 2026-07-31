// Firmware panel HTML rendering helpers.
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import { actionButton } from './gui-firmware-parse.js';
import type { FirmwareSnapshot } from './gui-firmware-parse.js';

function renderDevices(data: FirmwareSnapshot): string {
  const devices = data.devices.filter((device) => device.internal || device.updatable).slice(0, 20);
  if (!devices.length) return `<p>${escapeHtml(t('fwNoDevices'))}</p>`;
  return devices.map((device) => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(device.name)}</span>
        <span class="item-description">${escapeHtml(device.category)} · ${escapeHtml(device.version)} · ${escapeHtml(device.policyAction)} (${escapeHtml(device.risk)})</span>
      </div>`).join('');
}

function renderUpdates(data: FirmwareSnapshot): string {
  const updates = data.updates;
  if (!updates.length) return `<p>${escapeHtml(t('fwNoUpdates'))}</p>`;
  return updates.map((update) => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(update.name)}</span>
        <span class="item-description">${escapeHtml(update.version)} · ${escapeHtml(update.category)}</span>
        ${actionButton(t('fwApplyUpdate'), 'apply-update', `data-device-id="${escapeHtml(update.id)}"`)}
      </div>`).join('');
}

function renderPolicies(data: FirmwareSnapshot): string {
  return data.policies.map(({ category, action }) => `
      <div class="service-item">
        <span class="item-name">${escapeHtml(category)}</span>
        <span class="item-description">${escapeHtml(action)}</span>
        ${['auto', 'notify', 'confirm', 'never'].map((policy) =>
    actionButton(policy, 'set-policy', `data-category="${escapeHtml(category)}" data-policy="${policy}"`)).join(' ')}
      </div>`).join('');
}

function renderDashboard(data: FirmwareSnapshot): string {
  return section(t('fwDashboardTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwRefreshTimer'))}: ${data.refreshTimerEnabled ? t('intelActive') : t('intelInactive')}</p>
        <div class="services-list">${renderDevices(data)}</div>
        <h4>${escapeHtml(t('fwUpdatesTitle'))}</h4>
        <div class="services-list">${renderUpdates(data)}</div>`);
}

function renderOemNvidiaDock(data: FirmwareSnapshot): string {
  const dockDevices = [...data.dockPeripheral.dock, ...data.dockPeripheral.peripheral];
  const { hybrid } = data.platform;
  return `
      ${section(t('fwOemTitle'), `
        <p class="monitor-hint">${escapeHtml(data.oem.productName)} · LVFS BIOS ${escapeHtml(data.oem.lvfsBiosVersion)}</p>
        ${data.oem.supportUrl ? `<p class="monitor-hint"><a href="${escapeHtml(data.oem.supportUrl)}" target="_blank" rel="noopener">${escapeHtml(t('fwOemLink'))}</a></p>` : ''}
        <p class="monitor-hint">${escapeHtml(data.oem.note)}</p>`)}
      ${section(t('fwNvidiaTitle'), `
        <p class="monitor-hint">${data.nvidia.available
    ? `GSP ${escapeHtml(data.nvidia.gspVersion)} · VBIOS ${escapeHtml(data.nvidia.vbios)}`
    : escapeHtml(data.nvidia.note || t('fwNvidiaAbsent'))}</p>
        ${data.nvidia.regressionsNote ? `<p class="monitor-hint">${escapeHtml(data.nvidia.regressionsNote)}</p>` : ''}`)}
      ${section(t('fwDockTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwDockCount'))}: ${data.dockPeripheral.dock.length} · ${escapeHtml(t('fwPeriphCount'))}: ${data.dockPeripheral.peripheral.length}</p>
        ${dockDevices.slice(0, 6).map((device) => `<p class="monitor-hint">${escapeHtml(device.name)} · ${escapeHtml(device.version)} (${escapeHtml(device.category)})</p>`).join('') || `<p>${escapeHtml(t('fwNoDockDevices'))}</p>`}`)}
      ${section(t('fwHybridTitle'), `
        <p class="monitor-hint">${hybrid.hybridCapable ? escapeHtml(t('fwHybridActive')) : escapeHtml(t('fwHybridSingle'))}</p>
        <p class="monitor-hint">AMD ${hybrid.amdCards} · NVIDIA ${hybrid.nvidiaPresent ? t('intelActive') : t('intelInactive')}${hybrid.primeOffload ? ` · PRIME ${escapeHtml(hybrid.primeOffload)}` : ''}</p>`)}`;
}

function renderPlatform(data: FirmwareSnapshot): string {
  const { adaptive, battery, fans, pciLinks, psu } = data.platform;
  const degradedPcie = pciLinks.filter((link) => link.degraded);
  const validationBlock = data.validation.available
    ? `<p class="monitor-hint">${escapeHtml(t('fwValidation'))}: pre ${data.validation.preTimestamp ? new Date(data.validation.preTimestamp).toLocaleString() : '—'} · post ${data.validation.postTimestamp ? new Date(data.validation.postTimestamp).toLocaleString() : '—'}</p>
        ${data.validation.regressions.length
    ? `<p class="monitor-hint">${escapeHtml(t('fwRegression'))}: ${data.validation.regressions.map(escapeHtml).join(', ')}</p>`
    : `<p class="monitor-hint">${escapeHtml(t('fwValidationOk'))}</p>`}`
    : '';
  return section(t('fwPlatformTitle'), `
        <p class="monitor-hint">${escapeHtml(t('fwBattery'))}: ${battery?.capacityPercent ?? '—'}% · cycles ${battery?.cycleCount ?? '—'}${battery?.conservationMode !== null && battery ? ` · conservation ${battery.conservationMode ? 'on' : 'off'}` : ''}</p>
        ${actionButton(t('fwBatteryThreshold'), 'battery-threshold')}
        <p class="monitor-hint">${escapeHtml(t('fwAdaptive'))}: headroom ${adaptive.headroomC?.toFixed(1) ?? '—'}°C · RyzenAdj ${adaptive.ryzenadjAvailable ? t('intelActive') : t('intelInactive')}</p>
        ${adaptive.ryzenadjError ? `<p class="monitor-hint">${escapeHtml(adaptive.ryzenadjError)}</p>` : ''}
        ${adaptive.actions.slice(0, 3).map((action) => `<p class="monitor-hint">→ ${escapeHtml(action.type)} ${escapeHtml(action.value)}</p>`).join('')}
        <p class="monitor-hint">PSU est. ${psu.totalW?.toFixed(0) ?? '—'} W (${psu.loadPct?.toFixed(0) ?? '—'}% · ${escapeHtml(psu.efficiencyBand)})</p>
        <p class="monitor-hint">${escapeHtml(t('fwPcieTitle'))}: ${pciLinks.map((link) => `${escapeHtml(link.slot)} x${link.currentWidth ?? '?'}/${link.capWidth ?? '?'}`).join(', ') || '—'}</p>
        ${degradedPcie.length ? `<p class="monitor-hint">${escapeHtml(t('fwPcieDegraded'))}: ${degradedPcie.map((link) => escapeHtml(link.slot)).join(', ')}</p>` : ''}
        <p class="monitor-hint">${escapeHtml(t('fwFansTitle'))}: ${fans.rows.slice(0, 4).map((fan) => `${escapeHtml(fan.name)}#${fan.fan ?? '?'} ${fan.rpm ?? '?'}rpm`).join(' · ') || '—'}</p>
        ${fans.designerNote ? `<p class="monitor-hint">${escapeHtml(fans.designerNote)}</p>` : ''}
        ${validationBlock}`);
}

export function progressHtml(): string {
  return '<div class="progress-banner" data-fw-progress role="status" aria-live="polite"></div>';
}

export function renderFirmwarePanel(root: HTMLElement, data: FirmwareSnapshot): void {
  root.innerHTML = `
      ${progressHtml()}
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-fw-refresh>${escapeHtml(t('fwRefresh'))}</button>
        ${actionButton(t('fwEnableRefreshTimer'), 'enable-refresh')}
        ${actionButton(t('fwStageUpdates'), 'stage-updates')}
        ${actionButton(t('fwClearStaging'), 'clear-staging')}
        ${actionButton(t('fwPreValidate'), 'pre-validate')}
        ${actionButton(t('fwPostValidate'), 'post-validate')}
      </div>
      ${renderDashboard(data)}
      ${section(t('fwPolicyTitle'), `<div class="services-list">${renderPolicies(data)}</div>`)}
      ${section(t('fwStagingTitle'), `
        <p class="monitor-hint">${data.staging.length} ${escapeHtml(t('fwQueued'))}</p>
        ${data.staging.slice(0, 5).map((entry) => `<p class="monitor-hint">${escapeHtml(entry.name)} (${escapeHtml(entry.category)})</p>`).join('')}`)}
      ${renderOemNvidiaDock(data)}
      ${renderPlatform(data)}
    `;
  root.setAttribute('aria-busy', 'false');
}
