// Constants shared between tui-app.js and the screen mixins in screens/.
// Keep these in one place so the config loader's validation and the screens'
// cycling logic can never drift apart.
import os from 'os';
import path from 'path';

export const CONFIG_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'tui-config.json');
// User keybinding overrides: { "monitor.open": "Ctrl+M" }. Optional — a missing
// or broken file falls back to the registry defaults with a warning.
export const KEYBINDINGS_FILE = path.join(CONFIG_DIR, 'keybindings.json');
export const USER_THEMES_DIR = path.join(CONFIG_DIR, 'themes');

export const BAR_WIDTH = { detailed: 25, compact: 16 };
export const REFRESH_RATES_MS = [500, 1000, 2000, 5000];
export const PRECISION_STEPS = 3; // 0, 1, or 2 decimal places
