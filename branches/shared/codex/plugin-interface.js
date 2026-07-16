// Stable contract for third-party Codex diagnostic plugins (Node.js ESM modules).
// Plugins live in ~/.config/performance-mode-manager/plugins/*.js and are loaded
// by plugin-host.js — not native .so binaries (this app is Node/Electron).

export const PLUGIN_ABI_VERSION = 1;
export const MAX_PLUGIN_FILE_BYTES = 512 * 1024;
export const MAX_PLUGINS = 32;

export const REQUIRED_PLUGIN_EXPORTS = Object.freeze([
  'pluginName',
  'pluginVersion',
  'pluginAbiVersion',
  'poll',
]);

export function validatePluginModule(mod, fileName = 'unknown') {
  if (!mod || typeof mod !== 'object') {
    return { ok: false, reason: `${fileName}: module did not export an object` };
  }
  for (const key of REQUIRED_PLUGIN_EXPORTS) {
    if (typeof mod[key] !== 'function' && key !== 'pluginAbiVersion') {
      return { ok: false, reason: `${fileName}: missing export ${key}()` };
    }
  }
  const abi = typeof mod.pluginAbiVersion === 'function' ? mod.pluginAbiVersion() : mod.pluginAbiVersion;
  if (abi !== PLUGIN_ABI_VERSION) {
    return { ok: false, reason: `${fileName}: ABI ${abi} != host ${PLUGIN_ABI_VERSION}` };
  }
  const name = String(mod.pluginName?.() ?? '').trim();
  if (!name || name.length > 64 || !/^[\w.-]+$/.test(name)) {
    return { ok: false, reason: `${fileName}: invalid pluginName` };
  }
  return { ok: true, name, version: String(mod.pluginVersion?.() ?? '0.0.0') };
}