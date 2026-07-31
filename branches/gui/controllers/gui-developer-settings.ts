// Developer-mode settings panel: snapshot apply + control binding (extracted from gui-renderer).

export interface SudoPreset {
  readonly id: string;
  readonly ms: number;
  readonly label: string;
  readonly color: string;
  readonly note?: string;
  readonly disabled?: boolean;
}

export interface DeveloperSettingsHost {
  developerModeEnabled: boolean;
  sudoCachePresetId: string;
  sudoCacheScope: 'per-tab' | 'app-wide';
  _sudoPresets: SudoPreset[];
  listeners: AbortController;
  api: {
    getDeveloperSettings(): Promise<unknown>;
    setDeveloperMode(enabled: unknown): Promise<unknown>;
    setSudoCachePolicy(payload: unknown): Promise<unknown>;
  };
  applyDeveloperSettingsSnapshot(value: unknown): void;
  applyDeveloperModeUi(): void;
  showNotification(message: string, type?: string): unknown;
}

export { applyDeveloperSettingsSnapshot } from './gui-developer-settings-snapshot.js';
export { bindDeveloperSettingsControls } from './gui-developer-settings-bind.js';
