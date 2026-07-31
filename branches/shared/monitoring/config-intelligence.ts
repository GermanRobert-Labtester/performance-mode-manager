// Sysctl, dracut/initramfs, modprobe, and desktop autostart parsers.

export interface SysctlFileEntry {
  key: string;
  value: string;
  source: string;
}

interface SysctlConflict {
  key: string;
  sources?: string[];
  values?: string[];
  fileValue?: unknown;
  effective?: unknown;
  source?: string;
}

export function parseSysctlFile(text: unknown, sourcePath: string): SysctlFileEntry[] {
  const entries: SysctlFileEntry[] = [];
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

export function mergeSysctlSources(
  fileEntries: readonly SysctlFileEntry[] = [],
  runtime: Readonly<Record<string, unknown>> = {},
) {
  const byKey = new Map<string, {
    value: unknown;
    source: string;
    effective?: unknown;
    layer: 'file' | 'runtime';
  }>();
  const conflicts: SysctlConflict[] = [];
  for (const row of fileEntries) {
    const prev = byKey.get(row.key);
    if (prev && prev.value !== row.value) {
      conflicts.push({
        key: row.key,
        sources: [prev.source, row.source],
        values: [String(prev.value), row.value],
      });
    }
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

export function parseModprobeFile(text: unknown, sourcePath: string) {
  const options: Array<{
    type: string;
    module: string;
    args: string | null;
    source: string;
  }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const raw = line.trim();
    if (!raw || raw.startsWith('#')) continue;
    const match = /^(options|blacklist|install|remove)\s+(\S+)(?:\s+(.+))?$/.exec(raw);
    if (!match) continue;
    options.push({ type: match[1], module: match[2], args: match[3] ?? null, source: sourcePath });
  }
  return options;
}


export {
  parseDracutConf,
  recommendDracutOptimizations,
  parseInitramfsModules,
  parseDesktopFile,
  WAYLAND_KWIN_TUNABLES,
} from './config-dracut-desktop.js';
