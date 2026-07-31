// Developer toolchain intelligence — features 145–158.
// Pure + shared decls (async collectors live in developer-toolchain-intelligence.ts).

import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import { parseCcacheStats, adviseCcache } from '../monitoring/compiler-cache-intelligence.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export { parseCcacheStats, adviseCcache };

export function parseCargoVersion(text: unknown) {
  const raw = String(text ?? '');
  const rustc = /rustc\s+(\S+)/.exec(raw)?.[1];
  const cargo = /cargo\s+(\S+)/.exec(raw)?.[1];
  return { rustc, cargo };
}

export function parseLddMissing(text: unknown): string[] {
  const missing: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\S+)\s+=>\s+not found/.exec(line);
    if (match?.[1]) missing.push(match[1]);
  }
  return missing;
}

export function parseReadelfSecurity(text: unknown) {
  const raw = String(text ?? '');
  return {
    relro: /RELRO|Partial RELRO|Full RELRO/i.exec(raw)?.[0] ?? null,
    pie: /Type:\s+DYN.*PIE|Position-Independent/i.test(raw),
    nx: !/GNU_STACK.*RWE/.test(raw),
  };
}

export function parsePkgConfigPath(text: unknown): string[] {
  return String(text ?? '').split(':').filter(Boolean);
}

export function parseCrossGccList(text: unknown): string[] {
  const compilers: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /(gcc|g\+\+)-(\S+)/.exec(line);
    if (match?.[1] && match[2]) compilers.push(`${match[1]}-${match[2]}`);
  }
  return [...new Set(compilers)];
}

export function parseRustTargets(text: unknown): string[] {
  const targets: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\S+)\s+\(/.exec(line.trim());
    if (match?.[1]) targets.push(match[1]);
  }
  return targets;
}

export function parseGccHardening(text: unknown): string[] {
  const flags: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/stack|fortify|pie|relro|ssp/i.test(line)) flags.push(line.trim().slice(0, 100));
  }
  return flags;
}

