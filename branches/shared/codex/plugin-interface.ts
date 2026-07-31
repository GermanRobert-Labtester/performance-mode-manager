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

export interface CodexPluginModule {
  readonly pluginName: () => string;
  readonly pluginVersion: () => string;
  readonly pluginAbiVersion: number | (() => number);
  readonly poll: (hostDeps: Readonly<Record<string, unknown>>) => unknown | Promise<unknown>;
  readonly cleanup?: () => unknown | Promise<unknown>;
}

export type PluginValidation = {
  readonly ok: true;
  readonly name: string;
  readonly version: string;
  readonly plugin: CodexPluginModule;
} | {
  readonly ok: false;
  readonly reason: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Static preflight before dynamic import(). Integrity (SHA-256) proves the
 * bytes match a catalog hash; this rejects obvious process-escape APIs that
 * a "read-only diagnostic" plugin has no legitimate need for. Not a sandbox —
 * reduces residual in-process load risk after hash verification.
 */
const FORBIDDEN_PLUGIN_SOURCE: readonly { readonly re: RegExp; readonly label: string }[] = Object.freeze([
  { re: /\bchild_process\b/, label: 'child_process' },
  { re: /\bworker_threads\b/, label: 'worker_threads' },
  { re: /\bcluster\b/, label: 'cluster' },
  { re: /\beval\s*\(/, label: 'eval()' },
  { re: /\bnew\s+Function\s*\(/, label: 'new Function()' },
  { re: /\bFunction\s*\(\s*['"`]/, label: 'Function()' },
  { re: /\bprocess\.binding\s*\(/, label: 'process.binding' },
  { re: /\bprocess\.dlopen\s*\(/, label: 'process.dlopen' },
  { re: /\bWebAssembly\.(?:compile|instantiate)/, label: 'WebAssembly compile' },
  { re: /\bvm\.(?:runIn|compile)/, label: 'vm module execution' },
  { re: /from\s+['"]node:(?:child_process|worker_threads|cluster|vm|fs|net|dgram|http|https|tls)['"]/, label: 'dangerous node: import' },
  { re: /require\s*\(\s*['"](?:node:)?(?:child_process|worker_threads|cluster|vm|fs|net|dgram|http|https|tls)['"]\s*\)/, label: 'dangerous require' },
  { re: /\bfs\.(?:writeFile|writeFileSync|appendFile|unlink|rm|rmdir|mkdir|chmod|chown|createWriteStream)\b/, label: 'fs write APIs' },
  { re: /\bprocess\.(?:exit|kill|setuid|setgid|mainModule)\b/, label: 'process control' },
]);

export function preflightPluginSource(source: string, fileName = 'unknown'): { ok: true } | { ok: false; reason: string } {
  if (typeof source !== 'string') {
    return { ok: false, reason: `${fileName}: source is not text` };
  }
  if (Buffer.byteLength(source, 'utf8') > MAX_PLUGIN_FILE_BYTES) {
    return { ok: false, reason: `${fileName}: exceeds size cap` };
  }
  for (const rule of FORBIDDEN_PLUGIN_SOURCE) {
    if (rule.re.test(source)) {
      return { ok: false, reason: `${fileName}: blocked dangerous API (${rule.label})` };
    }
  }
  return { ok: true };
}

function pluginValidationFailure(fileName: string, reason: string): PluginValidation {
  return { ok: false, reason: `${fileName}: ${reason}` };
}

function resolvePluginAbi(pluginAbiVersion: unknown): unknown {
  return typeof pluginAbiVersion === 'function' ? pluginAbiVersion() : pluginAbiVersion;
}

function isValidPluginName(name: string): boolean {
  const tooLong = name.length > 64;
  const badChars = !/^[\w.-]+$/.test(name);
  return Boolean(name) && !tooLong && !badChars;
}

export function validatePluginModule(mod: unknown, fileName = 'unknown'): PluginValidation {
  if (!isRecord(mod)) return pluginValidationFailure(fileName, 'module did not export an object');

  const { pluginName, pluginVersion, pluginAbiVersion, poll, cleanup } = mod;
  const missingExport =
    typeof pluginName !== 'function' ? 'missing export pluginName()'
      : typeof pluginVersion !== 'function' ? 'missing export pluginVersion()'
        : typeof poll !== 'function' ? 'missing export poll()'
          : null;
  if (missingExport) return pluginValidationFailure(fileName, missingExport);

  const nameFn = pluginName as () => string;
  const versionFn = pluginVersion as () => string;
  const pollFn = poll as CodexPluginModule['poll'];
  const abi = resolvePluginAbi(pluginAbiVersion);
  if (abi !== PLUGIN_ABI_VERSION) {
    return pluginValidationFailure(fileName, `ABI ${abi} != host ${PLUGIN_ABI_VERSION}`);
  }

  const name = String(nameFn() ?? '').trim();
  if (!isValidPluginName(name)) return pluginValidationFailure(fileName, 'invalid pluginName');

  const cleanupFn = typeof cleanup === 'function'
    ? (cleanup as NonNullable<CodexPluginModule['cleanup']>)
    : undefined;
  return {
    ok: true,
    name,
    version: String(versionFn() ?? '0.0.0'),
    plugin: {
      pluginName: () => String(nameFn() ?? ''),
      pluginVersion: () => String(versionFn() ?? '0.0.0'),
      pluginAbiVersion: PLUGIN_ABI_VERSION,
      poll: (hostDeps) => pollFn(hostDeps),
      ...(cleanupFn ? { cleanup: () => cleanupFn() } : {}),
    },
  };
}
