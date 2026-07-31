import { BPFTRACE_SCRIPTS } from '../codex/bpftrace-library.js';
import { isJsonObject } from '../safe-json.js';

const SCRIPT_IDS = new Set(BPFTRACE_SCRIPTS.map((s) => s.id));
const PLUGIN_ID_RE = /^[\w.-]{1,64}$/;

export function asBpftraceScriptId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.trim() : '';
  return SCRIPT_IDS.has(id) ? id : null;
}

export function asPluginId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.trim() : '';
  return PLUGIN_ID_RE.test(id) ? id : null;
}

export interface PluginInstallPayload {
  id: string;
  url: string;
  sha256: string;
  capabilities: string[];
}

export function asPluginInstallPayload(value: unknown): PluginInstallPayload | null {
  if (!isJsonObject(value)) return null;
  const id = asPluginId(value.id);
  // Scheme-only check here; PluginService.assertSafePluginUrl enforces host policy.
  const rawUrl = typeof value.url === 'string' ? value.url.trim() : '';
  const url = /^https:\/\/[^@\s]+$/i.test(rawUrl) && rawUrl.length <= 2048 ? rawUrl : null;
  // Remote plugin install requires an integrity hash (mandatory, not optional).
  const sha256 =
    typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(value.sha256)
      ? value.sha256.toLowerCase()
      : null;
  if (!id || !url || !sha256) return null;
  const capabilities = Array.isArray(value.capabilities)
    ? value.capabilities
        .filter(
          (capability): capability is string =>
            typeof capability === 'string' && capability.length <= 32,
        )
        .slice(0, 5)
    : ['read-only'];
  return { id, url, sha256, capabilities };
}
