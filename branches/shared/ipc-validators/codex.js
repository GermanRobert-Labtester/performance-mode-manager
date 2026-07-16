import { BPFTRACE_SCRIPTS } from '../codex/bpftrace-library.js';

const SCRIPT_IDS = new Set(BPFTRACE_SCRIPTS.map(s => s.id));
const PLUGIN_ID_RE = /^[\w.-]{1,64}$/;

export function asBpftraceScriptId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  return SCRIPT_IDS.has(id) ? id : null;
}

export function asPluginId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  return PLUGIN_ID_RE.test(id) ? id : null;
}

export function asPluginInstallPayload(value) {
  if (!value || typeof value !== 'object') return null;
  const id = asPluginId(value.id);
  const url = typeof value.url === 'string' && /^https:\/\//.test(value.url.trim()) ? value.url.trim() : null;
  // Remote plugin install requires an integrity hash (mandatory, not optional).
  const sha256 = typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(value.sha256) ? value.sha256.toLowerCase() : null;
  if (!id || !url || !sha256) return null;
  const capabilities = Array.isArray(value.capabilities)
    ? value.capabilities.filter(c => typeof c === 'string' && c.length <= 32).slice(0, 5)
    : ['read-only'];
  return { id, url, sha256, capabilities };
}