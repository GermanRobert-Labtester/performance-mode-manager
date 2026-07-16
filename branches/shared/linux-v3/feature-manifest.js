// Parse TOML-like feature manifests and evaluate kernel/distro compatibility.

import { parseKernelVersion, kernelAtLeast } from './helpers.js';
import { detectDistroFromOsRelease } from './distro-abstraction.js';

/**
 * Minimal TOML-like parser for feature manifests.
 * Supports [section], key = "value", key = 123, key = true/false, # comments.
 */
export function parseFeatureManifest(text = '') {
  const sections = {};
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
    let value = kv[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else if (/^(true|false)$/i.test(value)) {
      value = value.toLowerCase() === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(value)) {
      value = Number(value);
    } else if (value.startsWith('[') && value.endsWith(']')) {
      value = value.slice(1, -1).split(',').map(v => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    }
    sections[current][key] = value;
  }
  return sections;
}

export function parseKernelRequirement(expr = '') {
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

export function checkKernelCompat(kernelVersionText, requirement) {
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

export function checkDistroCompat(distro, allowed = []) {
  const list = Array.isArray(allowed) ? allowed : String(allowed ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!list.length) return { compatible: true, reason: 'any distro' };
  const hit = list.some(d => distro === d || distro.includes(d));
  return {
    compatible: hit,
    reason: hit ? `${distro} in allowlist` : `${distro} not in [${list.join(', ')}]`,
  };
}

/**
 * Evaluate a parsed manifest against runtime environment.
 */
export function evaluateManifest(manifest = {}, env = {}) {
  const meta = manifest.meta ?? manifest.default ?? {};
  const features = manifest.features ?? {};
  const kernel = env.kernel ?? env.uname ?? '';
  const osRelease = env.osRelease ?? '';
  const distro = env.distro ?? detectDistroFromOsRelease(osRelease);
  const kernelReq = parseKernelRequirement(meta.kernel ?? meta.min_kernel ?? '');
  const kernelCheck = checkKernelCompat(kernel, kernelReq);
  const distroCheck = checkDistroCompat(distro, meta.distros ?? meta.distro ?? []);

  const featureRows = Object.entries(features).map(([id, spec]) => {
    const req = parseKernelRequirement(spec?.kernel ?? spec?.min_kernel ?? meta.kernel ?? '');
    const k = checkKernelCompat(kernel, req);
    const d = checkDistroCompat(distro, spec?.distros ?? meta.distros ?? []);
    const compatible = k.compatible && d.compatible;
    return {
      id,
      title: spec?.title ?? id,
      compatible,
      kernel: k,
      distro: d,
      complexity: spec?.complexity ?? meta.complexity ?? 'medium',
    };
  });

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

export function parseAndEvaluateManifest(text, env = {}) {
  return evaluateManifest(parseFeatureManifest(text), env);
}