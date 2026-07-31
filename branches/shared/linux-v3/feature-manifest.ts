// Parse TOML-like feature manifests and evaluate kernel/distro compatibility.

import { parseKernelVersion, kernelAtLeast } from './helpers.js';
import { detectDistroFromOsRelease } from './distro-abstraction.js';

export type ManifestValue = string | number | boolean | string[];
export type ManifestSection = Record<string, ManifestValue>;
export type FeatureManifest = Record<string, unknown>;
export type ParsedFeatureManifest = Record<string, ManifestSection>;
export interface KernelRequirement {
  readonly op: '>=' | '==';
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}
export interface ManifestEnvironment {
  readonly kernel?: string;
  readonly uname?: string;
  readonly osRelease?: string;
  readonly distro?: string;
}

function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function parseManifestValue(rawValue: string): ManifestValue {
  const value: ManifestValue = rawValue.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('[') && value.endsWith(']')) {
    return value.slice(1, -1).split(',').map(v => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  }
  return value;
}

/**
 * Minimal TOML-like parser for feature manifests.
 * Supports [section], key = "value", key = 123, key = true/false, # comments.
 */
export function parseFeatureManifest(text: unknown = ''): ParsedFeatureManifest {
  const sections: Record<string, ManifestSection> = {};
  let current = 'default';
  sections[current] = {};

  for (const rawLine of String(text ?? '').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      current = section[1].trim();
      if (!sections[current]) sections[current] = {};
      continue;
    }
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const rawValue = kv[2];
    if (!key || rawValue == null) continue;
    sections[current][key] = parseManifestValue(rawValue);
  }
  return sections;
}

export function parseKernelRequirement(expr: unknown = ''): KernelRequirement | null {
  const text = String(expr ?? '').trim();
  const ge = /^>=\s*(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  if (ge) {
    return {
      op: '>=',
      major: Number.parseInt(ge[1], 10),
      minor: Number.parseInt(ge[2], 10),
      patch: Number.parseInt(ge[3] ?? '0', 10),
    };
  }
  const exact = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  if (exact) {
    return {
      op: '==',
      major: Number.parseInt(exact[1], 10),
      minor: Number.parseInt(exact[2], 10),
      patch: Number.parseInt(exact[3] ?? '0', 10),
    };
  }
  return null;
}

export function checkKernelCompat(kernelVersionText: unknown, requirement: KernelRequirement | null) {
  const version = parseKernelVersion(kernelVersionText);
  if (!version || !requirement) return { compatible: true, reason: 'no requirement' };
  if (requirement.op === '>=') {
    return {
      compatible: kernelAtLeast(version, requirement),
      reason: kernelAtLeast(version, requirement)
        ? `kernel ${version.text} satisfies >= ${requirement.major}.${requirement.minor}.${requirement.patch}`
        : `kernel ${version.text} below >= ${requirement.major}.${requirement.minor}.${requirement.patch}`,
    };
  }
  const ok = version.major === requirement.major
    && version.minor === requirement.minor
    && version.patch === requirement.patch;
  return {
    compatible: ok,
    reason: ok ? 'exact kernel match' : `kernel ${version.text} != required ${requirement.major}.${requirement.minor}.${requirement.patch}`,
  };
}

export function checkDistroCompat(distro: string, allowed: unknown = []) {
  const list = (Array.isArray(allowed) ? allowed.filter((item): item is string => typeof item === 'string') : String(allowed ?? '').split(','))
    .map(s => s.trim()).filter(Boolean);
  if (!list.length) return { compatible: true, reason: 'any distro' };
  const hit = list.some(d => distro === d || distro.includes(d));
  return {
    compatible: hit,
    reason: hit ? `${distro} in allowlist` : `${distro} not in [${list.join(', ')}]`,
  };
}

function evaluateFeatureRow(
  id: string,
  row: Record<string, unknown>,
  ctx: { readonly kernel: string; readonly distro: string; readonly meta: Record<string, unknown> },
) {
  const req = parseKernelRequirement(row.kernel ?? row.min_kernel ?? ctx.meta.kernel ?? '');
  const k = checkKernelCompat(ctx.kernel, req);
  const d = checkDistroCompat(ctx.distro, row.distros ?? ctx.meta.distros ?? []);
  const complexity = typeof row.complexity === 'string'
    ? row.complexity
    : typeof ctx.meta.complexity === 'string' ? ctx.meta.complexity : 'medium';
  return {
    id,
    title: typeof row.title === 'string' ? row.title : id,
    compatible: k.compatible && d.compatible,
    kernel: k,
    distro: d,
    complexity,
  };
}

/**
 * Evaluate a parsed manifest against runtime environment.
 */
export function evaluateManifest(manifest: FeatureManifest = {}, env: ManifestEnvironment = {}) {
  const meta = recordValue(manifest.meta ?? manifest.default);
  const features = recordValue(manifest.features);
  for (const [section, value] of Object.entries(manifest)) {
    if (section.startsWith('features.') && section.length > 'features.'.length) {
      features[section.slice('features.'.length)] = recordValue(value);
    }
  }
  const kernel = env.kernel ?? env.uname ?? '';
  const osRelease = env.osRelease ?? '';
  const distro = env.distro ?? detectDistroFromOsRelease(osRelease);
  const kernelReq = parseKernelRequirement(meta.kernel ?? meta.min_kernel ?? '');
  const kernelCheck = checkKernelCompat(kernel, kernelReq);
  const distroCheck = checkDistroCompat(distro, meta.distros ?? meta.distro ?? []);

  const featureRows = Object.entries(features).map(([id, spec]) =>
    evaluateFeatureRow(id, recordValue(spec), { kernel, distro, meta }),
  );

  return {
    meta,
    distro,
    kernel,
    kernelCheck,
    distroCheck,
    compatible: kernelCheck.compatible && distroCheck.compatible,
    features: featureRows,
  };
}

export function parseAndEvaluateManifest(text: unknown, env: ManifestEnvironment = {}) {
  return evaluateManifest(parseFeatureManifest(text), env);
}
