// Sysctl, dracut/initramfs, modprobe, and desktop autostart parsers.

export function parseSysctlFile(text, sourcePath) {
  const entries = [];
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#') || raw.startsWith(';')) continue;
    const eq = raw.indexOf('=');
    if (eq < 0) continue;
    const key = raw.slice(0, eq).trim();
    const value = raw.slice(eq + 1).trim();
    if (!/^[\w./-]+$/.test(key)) continue;
    entries.push({ key, value, source: sourcePath });
  }
  return entries;
}

export function mergeSysctlSources(fileEntries = [], runtime = {}) {
  const byKey = new Map();
  const conflicts = [];
  for (const row of fileEntries) {
    const prev = byKey.get(row.key);
    if (prev && prev.value !== row.value) conflicts.push({ key: row.key, sources: [prev.source, row.source], values: [prev.value, row.value] });
    byKey.set(row.key, { value: row.value, source: row.source, layer: 'file' });
  }
  for (const [key, value] of Object.entries(runtime)) {
    const fileRow = byKey.get(key);
    if (fileRow && String(fileRow.value) !== String(value)) {
      conflicts.push({ key, fileValue: fileRow.value, effective: value, source: fileRow.source });
    }
    byKey.set(key, { value, source: fileRow?.source ?? '/proc/sys', effective: value, layer: 'runtime' });
  }
  return { entries: [...byKey.entries()].map(([key, meta]) => ({ key, ...meta })), conflicts };
}

export function parseModprobeFile(text, sourcePath) {
  const options = [];
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const match = /^(options|blacklist|install|remove)\s+(\S+)(?:\s+(.+))?$/.exec(raw);
    if (!match) continue;
    options.push({ type: match[1], module: match[2], args: match[3] ?? null, source: sourcePath });
  }
  return options;
}

export function parseDracutConf(text) {
  const directives = {};
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const kv = /^(\w+)\s*=\s*"?([^"]+)"?/.exec(raw);
    if (kv) directives[kv[1]] = kv[2];
    if (/^add_drivers\s*\+?=/.test(raw)) directives.add_drivers = raw;
    if (/^omit_drivers\s*\+?=/.test(raw)) directives.omit_drivers = raw;
  }
  return directives;
}

export function recommendDracutOptimizations(directives = {}, context = {}) {
  const suggestions = [];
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

export function parseInitramfsModules(text) {
  const modules = [];
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    modules.push(raw.split(/\s+/)[0]);
  }
  return modules;
}

export function parseDesktopFile(text, sourcePath) {
  const lines = String(text ?? '').split('\n');
  const data = { source: sourcePath, hidden: false, exec: null, name: null };
  for (const line of lines) {
    const kv = /^([^=]+)=(.*)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1].trim();
    const value = kv[2].trim();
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