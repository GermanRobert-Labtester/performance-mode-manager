// Pure HTML builders for the Codex diagnostics panel.
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import type { CodexSnapshot } from './gui-codex-parse.js';
import {
  renderClockPerfSections,
  renderDriftCrashSections,
  renderResourceSections,
  renderSensorsSection,
} from './gui-codex-render-core.js';
import { renderLinuxSurface, renderLinuxWide } from './gui-codex-render-surface.js';

export { renderLinuxSurface, renderLinuxWide } from './gui-codex-render-surface.js';

function renderPluginsAndTools(snapshot: CodexSnapshot, parts: string[]): void {
  const d = snapshot.root;
  const prediction = d.field('selfImprovement').field('samplePrediction');
  if (prediction.field('available').boolean()) {
    parts.push(section(t('codexImpact'), `<p>${escapeHtml(prediction.field('note').text())}</p>
        <p>boot Δ: ${prediction.field('bootTimeDeltaPct').number()?.toFixed(1) ?? '—'}% · PSI CPU Δ: ${prediction.field('psiCpuDelta').number()?.toFixed(2) ?? '—'}</p>
        ${snapshot.ansibleExport ? `<button type="button" class="action-btn" data-codex-action="export-ansible">${escapeHtml(t('codexExportAnsible'))}</button>` : ''}
        ${snapshot.shellExport ? `<button type="button" class="action-btn" data-codex-action="export-shell">${escapeHtml(t('codexExportShell'))}</button>` : ''}
        <button type="button" class="action-btn" data-codex-action="export-community">${escapeHtml(t('codexExportCommunity'))}</button>`));
  }

  const catalogRows = snapshot.plugins.catalog.slice(0, 6).map((plugin) => {
    const installed = snapshot.plugins.installedIds.has(plugin.id);
    const action = installed
      ? `<button type="button" class="action-btn" data-codex-action="remove-plugin" data-plugin-id="${escapeHtml(plugin.id)}">${escapeHtml(t('codexPluginRemove'))}</button>`
      : `<button type="button" class="action-btn" data-codex-action="install-plugin" data-plugin-id="${escapeHtml(plugin.id)}" data-plugin-url="${escapeHtml(plugin.install.url)}" data-plugin-sha="${escapeHtml(plugin.install.sha256)}">${escapeHtml(t('codexPluginInstall'))}</button>`;
    return `<li>${escapeHtml(plugin.name)} v${escapeHtml(plugin.version)} ${action}</li>`;
  }).join('');
  parts.push(section(t('codexPlugins'), `<p>${snapshot.plugins.loadedCount} loaded · ${snapshot.plugins.installedCount} installed · catalog: ${snapshot.plugins.catalog.length}${snapshot.plugins.catalogOffline ? ` (${escapeHtml(t('codexCatalogOffline'))})` : ''}</p>
      <ul>${catalogRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
      <button type="button" class="action-btn" data-codex-action="refresh-catalog">${escapeHtml(t('codexRefreshCatalog'))}</button>`));

  const scripts = snapshot.bpftrace.slice(0, 8).map((script) =>
    `<button type="button" class="action-btn" data-codex-action="bpftrace" data-script-id="${escapeHtml(script.id)}" title="${escapeHtml(script.description)}">${escapeHtml(script.title)}</button>`).join(' ');
  parts.push(section(t('codexBpftrace'), `<div class="action-row">${scripts}</div>`));
  parts.push(`<div class="action-row"><button type="button" class="action-btn" data-codex-action="refresh">${escapeHtml(t('refresh'))}</button>
      <button type="button" class="action-btn" data-codex-action="updates">${escapeHtml(t('codexCheckUpdates'))}</button></div>`);
}

export function renderCodexHtml(snapshot: CodexSnapshot | null): string {
  if (!snapshot) return '';
  const d = snapshot.root;
  const parts: string[] = [];
  renderSensorsSection(d, parts);
  renderClockPerfSections(d, parts);
  renderResourceSections(d, parts);
  renderDriftCrashSections(d, parts);
  renderLinuxSurface(d.field('linuxSurface'), parts);
  renderLinuxWide(d.field('linuxWide'), parts);
  renderPluginsAndTools(snapshot, parts);
  return parts.join('');
}
