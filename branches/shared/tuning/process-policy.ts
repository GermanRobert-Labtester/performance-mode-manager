// Profile-driven termination is deliberately narrower than the process list.
// Users can inspect every process, but automatic profiles may only close these
// well-known desktop applications.
export const KILLABLE_PROCESS_NAMES: readonly string[] = Object.freeze([
  'firefox', 'chrome', 'chromium', 'brave', 'spotify', 'slack', 'discord',
  'telegram', 'teams', 'zoom', 'evolution', 'thunderbird', 'rhythmbox',
  'vlc', 'libreoffice', 'dropbox', 'onedrive', 'obs', 'steam',
]);

export const PROTECTED_PROCESS_PATTERNS: readonly string[] = Object.freeze([
  'systemd', 'kernel', 'kthreadd', 'plasmashell', 'kwin', 'xorg', 'xwayland',
  'wayland', 'pipewire', 'wireplumber', 'pulseaudio', 'networkmanager',
  'dbus', 'sshd', 'performance-mode', 'electron', 'node', 'tsx', 'java',
  'qemu', 'virt', 'dockerd', 'containerd', 'sddm', 'gdm', 'login',
  'polkit', 'udisks', 'upower', 'kwallet', 'ksmserver',
]);

const ALIASES: ReadonlyMap<string, string> = new Map([
  ['google-chrome', 'chrome'],
  ['google-chrome-stable', 'chrome'],
  ['chrome-wrapper', 'chrome'],
  ['chromium-browser', 'chromium'],
  ['brave-browser', 'brave'],
  ['zoom.us', 'zoom'],
  ['libreoffice.bin', 'libreoffice'],
  ['obs-studio', 'obs'],
]);

export function commandProgramName(commandLine: unknown): string {
  const executable = String(commandLine ?? '').trim().split(/\s+/)[0] || '';
  return (executable.split('/').pop() ?? '').toLowerCase();
}

export function canonicalProcessName(value: unknown): string {
  const program = commandProgramName(value);
  return ALIASES.get(program) ?? program;
}

function tokensFrom(commandLine: unknown): string[] {
  return String(commandLine ?? '')
    .toLowerCase()
    .split(/[^a-z0-9+.-]+/)
    .filter(Boolean);
}

function tokenMatchesPattern(token: string, pattern: string): boolean {
  if (!token || !pattern) return false;
  // Exact token, or pattern-prefixed variants (kwin_wayland, nodejs, performance-mode-manager).
  return token === pattern
    || token.startsWith(`${pattern}-`)
    || token.startsWith(`${pattern}_`)
    || token.startsWith(`${pattern}.`);
}

export function isProtectedProcessName(commandLine: unknown): boolean {
  const program = commandProgramName(commandLine);
  const tokens = tokensFrom(commandLine);
  return PROTECTED_PROCESS_PATTERNS.some(pattern =>
    tokenMatchesPattern(program, pattern)
    || tokens.some(token => tokenMatchesPattern(token, pattern))
  );
}

export function isKillableProcessName(commandLine: unknown): boolean {
  if (isProtectedProcessName(commandLine)) return false;
  return KILLABLE_PROCESS_NAMES.includes(canonicalProcessName(commandLine));
}

export function normalizeKillableProcessName(value: unknown): string | null {
  // Reject shell metacharacters so profiles cannot smuggle commands.
  if (typeof value === 'string' && /[;|&$`<>\\]/.test(value)) return null;
  const canonical = canonicalProcessName(value);
  return KILLABLE_PROCESS_NAMES.includes(canonical) ? canonical : null;
}
