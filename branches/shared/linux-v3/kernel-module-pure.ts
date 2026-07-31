// Kernel module intelligence — features 49–58 (lsmod, modinfo, dkms, modprobe.d).
// Pure + shared decls (async collectors live in kernel-module-intelligence.ts).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, mergeCollectorResults,
} from './helpers.js';
import { parseModprobeFile } from '../monitoring/config-intelligence.js';
import {
  parseLsmod, suggestModuleBlacklists, MODULE_BLACKLIST_CANDIDATES,
} from '../monitoring/advanced-tuning-intelligence.js';
import type { CollectorResult } from './helpers.js';

export interface LoadedModule {
  readonly name: string;
  readonly size: number;
  readonly usedByCount: number;
  readonly usedBy: string[];
}
export type ModprobeEntry = ReturnType<typeof parseModprobeFile>[number];

export const MODPROBE_DIR = '/etc/modprobe.d';

export function parseLsmodDetailed(text: unknown): LoadedModule[] {
  const modules: LoadedModule[] = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3) continue;
    modules.push({
      name: cols[0] ?? '',
      size: Number.parseInt(cols[1] ?? '0', 10),
      usedByCount: Number.parseInt(cols[2] ?? '0', 10),
      usedBy: cols.slice(3).join(',').split(',').filter(Boolean),
    });
  }
  return modules;
}

export function parseModinfoFields(text: unknown) {
  const fields: Record<string, string> = {};
  for (const line of String(text ?? '').split('\n')) {
    const idx = line.indexOf(':');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    fields[key] = value;
  }
  return {
    name: fields.name ?? fields.filename ?? null,
    version: fields.version ?? fields.vermagic ?? null,
    author: fields.author ?? null,
    description: fields.description ?? null,
    signer: fields.signer ?? null,
    sigKey: fields.sig_key ?? null,
    depends: (fields.depends ?? '').split(',').filter(Boolean),
    parm: fields.parm ?? null,
  };
}

export function parseDkmsStatus(text: unknown) {
  const rows: Array<{ module: string; version: string; kernel: string; arch: string; status: string }> = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const m = /^(\S+),\s*([^,]+),\s*([^,]+),\s*(\S+)(?::\s*(.+))?$/.exec(line.trim());
    if (!m) continue;
    rows.push({
      module: m[1] ?? '',
      version: m[2] ?? '',
      kernel: m[3] ?? '',
      arch: m[4] ?? '',
      status: (m[5] ?? 'installed').trim(),
    });
  }
  const broken = rows.filter(r => /built|added/i.test(r.status) && !/installed/i.test(r.status));
  return { modules: rows, broken, total: rows.length };
}

export function detectModprobeConflicts(entries: readonly ModprobeEntry[] = []) {
  const byModule = new Map<string, ModprobeEntry[]>();
  const conflicts: Array<{
    module: string;
    kind: 'duplicate-blacklist' | 'conflicting-options';
    sources?: string[];
    values?: Array<string | null>;
  }> = [];
  for (const row of entries) {
    const list = byModule.get(row.module) ?? [];
    list.push(row);
    byModule.set(row.module, list);
  }
  for (const [module, rows] of byModule) {
    const blacklists = rows.filter(r => r.type === 'blacklist');
    const options = rows.filter(r => r.type === 'options');
    if (blacklists.length > 1) {
      conflicts.push({ module, kind: 'duplicate-blacklist', sources: blacklists.map(r => r.source) });
    }
    const optionArgs = options.map(r => r.args).filter(Boolean);
    if (new Set(optionArgs).size > 1) {
      conflicts.push({ module, kind: 'conflicting-options', values: optionArgs });
    }
  }
  return conflicts;
}

export function assessModuleUnloadSafety(modules: readonly LoadedModule[] = []) {
  const inUse = modules.filter(m => m.usedByCount > 0);
  const critical = inUse.filter(m =>
    /^(nvidia|amdgpu|i915|nouveau|kvm|vfio|bonding|bridge|nfs|cifs|ext4|xfs|btrfs)$/.test(m.name)
  );
  return {
    inUseCount: inUse.length,
    critical: critical.map(m => m.name),
    safeCandidates: modules.filter(m => m.usedByCount === 0).map(m => m.name).slice(0, 12),
    guidance: critical.length
      ? 'Do not rmmod critical in-use modules without stopping dependents'
      : 'Unused modules may be candidates for blacklist after validation',
  };
}

