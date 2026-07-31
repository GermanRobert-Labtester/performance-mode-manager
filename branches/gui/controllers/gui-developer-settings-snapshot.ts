// Apply developer-settings IPC snapshot onto host state.
import { asRecord, textValue, finiteNumber } from '../renderer-contracts.js';
import type { DeveloperSettingsHost, SudoPreset } from './gui-developer-settings.js';

function riskSuffix(risk: unknown): string {
  if (risk === 'recommended') return ' — recommended';
  if (risk === 'extreme') return ' — EXTREMELY DANGEROUS';
  if (risk === 'high') return ' — HIGH RISK';
  return '';
}

function isValidPresetFields(
  id: string | null | undefined,
  label: string | null | undefined,
  color: string | null | undefined,
  ms: number,
): boolean {
  if (!id || !label || !color) return false;
  return Number.isSafeInteger(ms) && ms >= 0;
}

function parsePreset(candidate: unknown): SudoPreset | null {
  const preset = asRecord(candidate);
  if (!preset) return null;
  const id = textValue(preset.id, 32);
  const label = textValue(preset.label, 256);
  const color = textValue(preset.color, 32);
  const ms = finiteNumber(preset.ms, -1);
  if (!isValidPresetFields(id, label, color, ms)) return null;
  const note = textValue(preset.note, 1000);
  return {
    id: id!,
    ms,
    label: `${label}${riskSuffix(preset.risk)}`,
    color: color!,
    ...(note ? { note } : {}),
    disabled: preset.disabled === true,
  };
}

export function applyDeveloperSettingsSnapshot(host: DeveloperSettingsHost, value: unknown): void {
  const snap = asRecord(value);
  if (!snap) return;
  host.developerModeEnabled = snap.developerModeEnabled === true;
  host.sudoCachePresetId = textValue(snap.sudoCachePresetId, 32) ?? '15s';
  host.sudoCacheScope = snap.sudoCacheScope === 'app-wide' ? 'app-wide' : 'per-tab';
  if (!Array.isArray(snap.presets) || !snap.presets.length) return;
  const presets = snap.presets.slice(0, 16).flatMap((candidate) => {
    const preset = parsePreset(candidate);
    return preset ? [preset] : [];
  });
  if (presets.length > 0) host._sudoPresets = presets;
}
