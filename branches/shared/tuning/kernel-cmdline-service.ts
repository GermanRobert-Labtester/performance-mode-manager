// Curated, validated kernel command-line parameter management via `grubby`
// — the correct, BLS-aware tool on this Fedora system (confirmed during
// design: /etc/default/grub's GRUB_CMDLINE_LINUX is empty and inert here;
// /etc/kernel/cmdline is the real source, matching the booted /proc/cmdline
// exactly). Every write goes through grubby, never a hand-edited config
// file, and only ever for a parameter key present in KNOWN_KERNEL_PARAMS.
import fs from 'fs/promises';
import { assertSafeSystemPath } from '../safe-path.js';
// fs.readFile used for Debian /etc/default/grub (outside narrow safe-path read roots).
import { AMD_KERNEL_PARAMS } from '../monitoring/amd-intelligence.js';
import type { PrivilegedCommandRunner } from './privileged-file-write.js';

async function readSysFile(filePath: string): Promise<string> {
  const safePath = assertSafeSystemPath(filePath, { forWrite: false });
  return (await fs.readFile(safePath, 'utf8')).trim();
}

export const KERNEL_PARAM_CATEGORIES = Object.freeze([
  'amd', 'gpu', 'io', 'security', 'network', 'general',
]);

export type KernelParamCategory = 'amd' | 'gpu' | 'io' | 'security' | 'network' | 'general';

export interface KernelParam {
  readonly key: string;
  readonly category: KernelParamCategory;
  readonly label: string;
  readonly valueHint: string;
  readonly description: string;
  readonly effect: string;
  readonly dangerLevel: string;
  readonly sideEffects: string;
}

function amdKernelParam({
  families: _families,
  ...entry
}: (typeof AMD_KERNEL_PARAMS)[number]): KernelParam {
  return { category: 'amd', ...entry };
}

export const KNOWN_KERNEL_PARAMS: readonly KernelParam[] = Object.freeze([
  {
    key: 'i2c_designware.disable_runtime_pm',
    category: 'io',
    label: 'Disable I2C runtime power management',
    valueHint: '0 or 1',
    description: 'Prevents the i2c_designware controller from entering runtime power-save states.',
    effect: 'Works around timeout/cascade-failure bugs on some Lenovo/AMD laptops where the controller ' +
      'wakes unreliably from a low-power state, at the cost of marginally higher idle power draw.',
    dangerLevel: 'medium',
    sideEffects: 'Slightly higher idle power consumption. No known boot-reliability risk.'
  },
  {
    key: 'i2c-designware.bus_freq_hz',
    category: 'io',
    label: 'I2C bus frequency (hyphenated driver variant)',
    valueHint: 'Hz, e.g. 400000',
    description: 'Sets the I2C bus clock frequency for the hyphenated i2c-designware module name used by ' +
      'some kernel versions.',
    effect: 'Lower frequencies can work around signal-integrity timeouts on some hardware.',
    dangerLevel: 'medium',
    sideEffects: 'Slower I2C-attached device communication (touchpad/keyboard controllers on many laptops).'
  },
  {
    key: 'amdgpu.dcdebugmask',
    category: 'gpu',
    label: 'AMDGPU Display Core debug mask',
    valueHint: 'hex bitmask, e.g. 0x10',
    description: 'Disables specific AMDGPU Display Core (DC) features/workarounds by bitmask.',
    effect: 'Can work around DMCUB/display-core faults by disabling the specific subsystem involved.',
    dangerLevel: 'high',
    sideEffects: 'Wrong bits can disable needed display features, causing blank screens or broken multi-monitor setups.'
  },
  {
    key: 'amdgpu.abmlevel',
    category: 'gpu',
    label: 'AMDGPU Adaptive Backlight Management level',
    valueHint: '0-4 (0 disables ABM)',
    description: 'Sets the aggressiveness of automatic backlight dimming based on displayed content.',
    effect: 'Lower/zero values disable ABM-related flicker some panels exhibit.',
    dangerLevel: 'medium',
    sideEffects: 'Reduced battery life if ABM is disabled; no boot-reliability risk.'
  },
  {
    key: 'preempt',
    category: 'general',
    label: 'Kernel preemption model',
    valueHint: 'none, voluntary, full',
    description: 'Selects the kernel preemption model.',
    effect: '"full" favors low-latency desktop responsiveness over raw throughput.',
    dangerLevel: 'medium',
    sideEffects: 'Rarely, some drivers behave differently under different preemption models. No boot-reliability risk.'
  },
  {
    key: 'ipv6.disable',
    category: 'network',
    label: 'Disable IPv6',
    valueHint: '0 or 1',
    description: 'Disables the IPv6 protocol stack entirely.',
    effect: 'Avoids IPv6-related connectivity flakiness on networks with broken IPv6.',
    dangerLevel: 'medium',
    sideEffects: 'Any IPv6-only service becomes unreachable. No boot-reliability risk.'
  },
  ...AMD_KERNEL_PARAMS.map(amdKernelParam),
]);

const KNOWN_PARAM_KEYS: ReadonlySet<string> = new Set(KNOWN_KERNEL_PARAMS.map(p => p.key));
// Deliberately permissive but bounded: hex (0x...), plain integers, and
// short bare words (voluntary/full/none) — never shell metacharacters or
// arbitrary-length free text.
const SAFE_VALUE_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/;

export function findKnownParam(key: unknown): KernelParam | null {
  return KNOWN_KERNEL_PARAMS.find(p => p.key === key) ?? null;
}

export type BootBackendName = 'grubby' | 'update-grub';
export interface BootBackend {
  readonly backend: BootBackendName;
  readonly cmdlinePath: string;
  readonly distroFamily: 'debian' | 'fedora' | 'unknown';
}

export function detectBootBackend(osReleaseText: unknown = ''): BootBackend {
  const text = String(osReleaseText);
  if (/^ID=debian$|^ID=ubuntu$/m.test(text) || /ID_LIKE=.*debian/i.test(text)) {
    return { backend: 'update-grub', cmdlinePath: '/etc/default/grub', distroFamily: 'debian' };
  }
  if (/^ID=fedora$|^ID=rhel$|^ID=centos$|^ID=rocky$|^ID=almalinux$/m.test(text)) {
    return { backend: 'grubby', cmdlinePath: '/etc/kernel/cmdline', distroFamily: 'fedora' };
  }
  return { backend: 'grubby', cmdlinePath: '/etc/kernel/cmdline', distroFamily: 'unknown' };
}

function parseGrubCmdlineLinux(grubText: unknown): string {
  const match = /^GRUB_CMDLINE_LINUX="([^"]*)"/m.exec(String(grubText ?? ''));
  return match ? match[1] : '';
}

export interface CurrentCmdline {
  readonly booted: string;
  readonly pending: string;
  readonly backend: BootBackend;
}

export async function readCurrentCmdline(osReleaseText: string | null = null): Promise<CurrentCmdline> {
  let osRelease = osReleaseText;
  if (osRelease == null) {
    try {
      osRelease = await readSysFile('/etc/os-release');
    } catch {
      osRelease = '';
    }
  }
  const backend = detectBootBackend(osRelease);
  const booted = await readSysFile('/proc/cmdline').catch(() => '');
  let pending = '';
  if (backend.backend === 'update-grub') {
    try {
      const grub = await fs.readFile('/etc/default/grub', 'utf8');
      pending = parseGrubCmdlineLinux(grub);
    } catch {
      pending = '';
    }
  } else {
    pending = await readSysFile(backend.cmdlinePath).catch(() => '');
  }
  return { booted, pending, backend };
}

export function resolveParamSource(
  paramKey: string,
  { booted = '', pending = '', backend = detectBootBackend() }: Partial<CurrentCmdline> = {},
) {
  const bootedValue = parseCmdlineValue(booted, paramKey);
  const pendingValue = parseCmdlineValue(pending, paramKey);
  if (bootedValue != null && pendingValue == null) return { source: 'runtime-only', booted: bootedValue, pending: null };
  if (pendingValue != null) {
    return {
      source: backend.backend === 'grubby' ? 'grubby/kernel-cmdline' : 'grub-default/update-grub',
      booted: bootedValue,
      pending: pendingValue,
    };
  }
  return { source: 'unset', booted: bootedValue, pending: pendingValue };
}

/**
 * @param {{ booted: string, pending: string } | null} cmdline
 * @param {{ backend: string, cmdlinePath: string, distroFamily: string } | null} backend
 */
export async function getEnrichedKernelParams(
  cmdline: CurrentCmdline | null = null,
  backend: BootBackend | null = null,
) {
  const resolved = cmdline ?? await readCurrentCmdline();
  const boot = backend ?? resolved.backend ?? detectBootBackend();
  return KNOWN_KERNEL_PARAMS.map(param => ({
    ...param,
    ...resolveParamSource(param.key, { booted: resolved.booted, pending: resolved.pending, backend: boot }),
  }));
}

export function parseCmdlineValue(cmdline: unknown, key: unknown): string | null {
  if (typeof key !== 'string' || !key) return null;
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escapedKey}=([^\\s]+)`).exec(String(cmdline ?? ''));
  return match ? match[1] : null;
}

// Returns the exact grubby argv, or null if paramKey/value fail
// validation. Never string-concatenated — the caller passes this straight
// to execFile via SensitiveAuthSession.runPrivileged.
export function buildGrubbyArgs(paramKey: unknown, value: unknown): string[] | null {
  if (typeof paramKey !== 'string') return null;
  if (!KNOWN_PARAM_KEYS.has(paramKey)) return null;
  if (value == null) {
    return ['--update-kernel=ALL', `--remove-args=${paramKey}`];
  }
  if (!SAFE_VALUE_PATTERN.test(String(value))) return null;
  return ['--update-kernel=ALL', `--args=${paramKey}=${value}`];
}

export function buildDebianGrubScript(paramKey: unknown, value: unknown): string | null {
  if (typeof paramKey !== 'string') return null;
  if (!KNOWN_PARAM_KEYS.has(paramKey)) return null;
  if (value != null && !SAFE_VALUE_PATTERN.test(String(value))) return null;
  const token = value == null ? '' : `${paramKey}=${value}`;
  const removeRe = paramKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const script = value == null
    ? `sed -i -E 's/(GRUB_CMDLINE_LINUX="[^"]*)\\s*${removeRe}(=[^\\s"]*)?\\s*/\\1 /' /etc/default/grub && update-grub`
    : `sed -i -E 's/(GRUB_CMDLINE_LINUX="[^"]*)\\s*${removeRe}(=[^\\s"]*)?\\s*/\\1 /' /etc/default/grub && sed -i -E 's/^GRUB_CMDLINE_LINUX="(.*)"/GRUB_CMDLINE_LINUX="\\1 ${token}"/' /etc/default/grub && update-grub`;
  return script;
}

export async function applyKernelParam(
  paramKey: unknown,
  value: unknown,
  authSession: PrivilegedCommandRunner | null | undefined,
  options: { readonly backend?: BootBackend } = {},
) {
  if (!authSession) return { success: false, stdout: '', stderr: 'Authentication required' };
  const backend = options.backend ?? (await readCurrentCmdline()).backend;
  if (backend?.backend === 'update-grub') {
    const script = buildDebianGrubScript(paramKey, value);
    if (!script) {
      return { success: false, stdout: '', stderr: `Rejected: unknown parameter or invalid value for "${paramKey}"` };
    }
    return authSession.runPrivileged('bash', ['-c', script]);
  }
  const args = buildGrubbyArgs(paramKey, value);
  if (!args) {
    return { success: false, stdout: '', stderr: `Rejected: unknown parameter or invalid value for "${paramKey}"` };
  }
  return authSession.runPrivileged('grubby', args);
}
