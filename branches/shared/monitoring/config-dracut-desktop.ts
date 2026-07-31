// Dracut and desktop config helpers.

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function integerValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value.trim())) return null;
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) ? number : null;
}
export function parseDracutConf(text: unknown): Record<string, string> {
  const directives: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const kv = /^(\w+)\s*=\s*"?([^"]+)"?/.exec(raw);
    if (kv?.[1] && kv[2] !== undefined) directives[kv[1]] = kv[2];
    if (/^add_drivers\s*\+?=/.test(raw)) directives.add_drivers = raw;
    if (/^omit_drivers\s*\+?=/.test(raw)) directives.omit_drivers = raw;
  }
  return directives;
}

export function recommendDracutOptimizations(
  directives: Readonly<Record<string, string>> = {},
  context: { hasSingleRootFs?: boolean; rotationalDisks?: number } = {},
) {
  const suggestions: Array<{ key: string; value: string; reason: string }> = [];
  if (!directives.hostonly && context.hasSingleRootFs) {
    suggestions.push({ key: 'hostonly', value: 'yes', reason: 'Enable hostonly to shrink initrd when hardware is stable.' });
  }
  if (!directives.hostonly_cmdline && directives.hostonly) {
    suggestions.push({ key: 'hostonly_cmdline', value: 'yes', reason: 'Include kernel cmdline in hostonly initrd.' });
  }
  if (context.rotationalDisks === 0 && !/omit_drivers.*floppy/.test(JSON.stringify(directives))) {
    suggestions.push({ key: 'omit_drivers', value: '" floppy "', reason: 'NVMe-only systems rarely need floppy drivers in initrd.' });
  }
  return suggestions;
}

export function parseInitramfsModules(text: unknown): string[] {
  const modules: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const module = raw.split(/\s+/)[0];
    if (module) modules.push(module);
  }
  return modules;
}

export function parseDesktopFile(text: unknown, sourcePath: string) {
  const lines = String(text ?? '').split('\n');
  const data: {
    source: string;
    hidden: boolean;
    exec: string | null;
    name: string | null;
  } = { source: sourcePath, hidden: false, exec: null, name: null };
  for (const line of lines) {
    const kv = /^([^=]+)=(.*)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1]?.trim();
    const value = kv[2]?.trim();
    if (!key || value === undefined) continue;
    if (key === 'Hidden') data.hidden = /true|1/i.test(value);
    if (key === 'Exec') data.exec = value;
    if (key === 'Name') data.name = value;
    if (key === 'X-GNOME-Autostart-enabled') data.hidden = value === 'false';
  }
  return data;
}

export const WAYLAND_KWIN_TUNABLES = Object.freeze([
  {
    key: 'KWIN_DRM_NO_AMS',
    category: 'wayland',
    description: 'Disable AMD Adaptive Management for color on some panels.',
    effect: 'Can fix color-management flicker; may affect HDR on some displays.',
  },
  {
    key: 'KWIN_X11_REFRESH_RATE',
    category: 'wayland',
    description: 'Target refresh rate hint for XWayland clients.',
    effect: 'Aligns XWayland frame pacing with native Wayland refresh.',
  },
  {
    key: '__GL_SYNC_TO_VBLANK',
    category: 'gpu',
    description: 'NVIDIA OpenGL vsync for XWayland/Electron apps.',
    effect: 'May reduce tearing in Chromium/Electron on hybrid NVIDIA setups.',
  },
  {
    key: 'QT_QPA_PLATFORM',
    category: 'wayland',
    description: 'Qt platform plugin (wayland vs xcb).',
    effect: 'Forces Qt apps onto Wayland native when set to wayland.',
  },
]);
