// Configuration export/import for EnhancedGUI.
import { PROCESS_VIEW_IDS, type ProcessViewId } from '../shared/process-views.js';
import { themedConfirm } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { storageParse } from './storage.js';
import { asRecord, stringList, textValue } from './renderer-contracts.js';
import type { RendererApi } from './renderer-api.js';
import type { AppearanceManager } from './appearance.js';

const KEYBINDINGS_KEY = 'keybindings';

export type RendererConfigHost = {
  api: RendererApi;
  appearance: AppearanceManager;
  processView: ProcessViewId;
  activeProfileKey: string | null;
  showNotification(msg: string, type?: string): void;
};

function parseProcessView(value: unknown): ProcessViewId | null {
  return PROCESS_VIEW_IDS.find((candidate) => candidate === value) ?? null;
}

export function configSnapshot(host: RendererConfigHost): Record<string, unknown> {
  return {
    theme: host.appearance.theme,
    density: host.appearance.density,
    effects: host.appearance.effects,
    fontScale: host.appearance.fontScale,
    zoomFactor: host.appearance.zoom,
    processView: host.processView,
    activeProfile: host.activeProfileKey,
    keybindings: storageParse(KEYBINDINGS_KEY, null) ?? {},
  };
}

export async function exportConfiguration(host: RendererConfigHost): Promise<void> {
  const formatSelect = document.getElementById('config-export-format');
  const format = formatSelect instanceof HTMLSelectElement ? formatSelect.value : 'json';
  try {
    const result = asRecord(await host.api.exportConfig(format, configSnapshot(host)));
    if (result?.canceled === true) return;
    if (result?.success !== true) {
      host.showNotification(textValue(result?.error, 2000) ?? 'Export failed', 'error');
      return;
    }
    host.showNotification(t('configExported', { path: textValue(result.filePath, 4096) ?? '' }), 'success');
  } catch (error) {
    logWarn('Config export failed:', error);
    host.showNotification('Export failed', 'error');
  }
}

export async function importConfiguration(host: RendererConfigHost): Promise<void> {
  let response: unknown;
  try {
    response = await host.api.importConfig();
  } catch (error) {
    logWarn('Config import failed:', error);
    host.showNotification('Import failed', 'error');
    return;
  }
  const result = asRecord(response);
  if (result?.canceled === true) return;
  if (result?.success !== true) {
    host.showNotification(textValue(result?.error, 2000) ?? 'Import failed', 'error');
    return;
  }

  // Hardware warnings go in front of the confirm, not after it: their whole
  // purpose is to inform the decision the user is about to make.
  const lines: string[] = [];
  const warnings = stringList(result.warnings, 100, 2000);
  const ignored = stringList(result.ignored, 100, 256);
  if (warnings.length) lines.push(...warnings, '');
  if (ignored.length) lines.push(t('configImportIgnored', { keys: ignored.join(', ') }), '');
  lines.push('Apply these settings?');
  if (!await themedConfirm(lines.join('\n'), { title: 'Import configuration', confirmLabel: 'Apply' })) return;

  const applied = applyImportedConfig(host, result.config);
  host.showNotification(t('configImported', { count: applied }), 'success');
}

// Each value goes through the same setter the UI uses, so an imported file
// cannot reach a state the UI could not. activeProfile and keybindings travel
// in an export for reference but are not applied: importing preferences must
// not silently re-tune the machine or remap keys underneath the user.
export function applyImportedConfig(host: RendererConfigHost, value: unknown): number {
  const config = asRecord(value) ?? {};
  let applied = 0;
  const set = (condition: boolean, apply: () => void): void => {
    if (!condition) return;
    apply();
    applied += 1;
  };

  const theme = textValue(config.theme, 128);
  const density = textValue(config.density, 128);
  const effects = textValue(config.effects, 128);
  const fontScale = typeof config.fontScale === 'number' && Number.isFinite(config.fontScale) ? config.fontScale : null;
  const zoomFactor = typeof config.zoomFactor === 'number' && Number.isFinite(config.zoomFactor) ? config.zoomFactor : null;
  const processView = parseProcessView(config.processView);
  set(theme !== null, () => host.appearance.setTheme(theme));
  set(density !== null, () => host.appearance.setDensity(density));
  set(effects !== null, () => host.appearance.setEffects(effects));
  set(fontScale !== null, () => host.appearance.setFontScale(fontScale));
  set(zoomFactor !== null, () => host.appearance.setZoom(zoomFactor));
  if (processView !== null) {
    host.processView = processView;
    applied += 1;
  }

  return applied;
}
