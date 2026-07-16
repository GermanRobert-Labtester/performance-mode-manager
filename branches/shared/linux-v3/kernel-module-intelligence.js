// Kernel module intelligence — features 49–58 (lsmod, modinfo, dkms, modprobe.d).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, mergeCollectorResults,
} from './helpers.js';
import { parseModprobeFile } from '../monitoring/config-intelligence.js';
import {
  parseLsmod, suggestModuleBlacklists, MODULE_BLACKLIST_CANDIDATES,
} from '../monitoring/advanced-tuning-intelligence.js';

const MODPROBE_DIR = '/etc/modprobe.d';

export function parseLsmodDetailed(text) {
  const modules = [];
  for (const line of String(text ?? '').trim().split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 3) continue;
    modules.push({
      name: cols[0],
      size: Number.parseInt(cols[1], 10),
      usedByCount: Number.parseInt(cols[2], 10),
      usedBy: cols.slice(3).join(',').split(',').filter(Boolean),
    });
  }
  return modules;
}

export function parseModinfoFields(text) {
  const fields = {};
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

export function parseDkmsStatus(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const m = /^(\S+),\s*([^,]+),\s*([^,]+),\s*(\S+)(?::\s*(.+))?$/.exec(line.trim());
    if (!m) continue;
    rows.push({
      module: m[1],
      version: m[2],
      kernel: m[3],
      arch: m[4],
      status: (m[5] ?? 'installed').trim(),
    });
  }
  const broken = rows.filter(r => /built|added/i.test(r.status) && !/installed/i.test(r.status));
  return { modules: rows, broken, total: rows.length };
}

export function detectModprobeConflicts(entries = []) {
  const byModule = new Map();
  const conflicts = [];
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

export function assessModuleUnloadSafety(modules = []) {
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

export async function listModprobeEntries() {
  const entries = [];
  try {
    const files = await fs.readdir(MODPROBE_DIR);
    for (const file of files) {
      if (!file.endsWith('.conf')) continue;
      const full = path.join(MODPROBE_DIR, file);
      const text = await readSys(full);
      if (text) entries.push(...parseModprobeFile(text, full));
    }
  } catch { /* ignore */ }
  return entries;
}

export async function inspectLsmodInventory() {
  const lsmod = await cmd('lsmod', [], 10_000);
  const modules = parseLsmodDetailed(lsmod ?? '');
  const available = lsmod != null;
  return {
    available,
    features: {
      49: makeFeature(
        available ? 'ok' : 'unavailable',
        { count: modules.length, sample: modules.slice(0, 15) },
        `${modules.length} loaded kernel modules`,
        modules.length > 200 ? ['Large module footprint — review autoloaded drivers'] : [],
      ),
      56: makeFeature(
        available ? 'info' : 'unavailable',
        {
          withDeps: modules.filter(m => m.usedBy.length).slice(0, 10).map(m => ({
            name: m.name,
            usedBy: m.usedBy,
          })),
        },
        'Module dependency edges from lsmod used-by column',
        [],
      ),
    },
  };
}

export async function inspectModinfoSample() {
  const lsmod = await cmd('lsmod', [], 8000);
  const modules = parseLsmod(lsmod ?? '').slice(0, 6);
  const infos = [];
  for (const mod of modules) {
    const raw = await cmd('modinfo', [mod], 6000);
    if (raw) infos.push(parseModinfoFields(raw));
  }
  const unsigned = infos.filter(i => !i.signer && !i.sigKey);
  const available = infos.length > 0;
  return {
    available,
    features: {
      50: makeFeature(
        available ? 'ok' : 'unavailable',
        { modules: infos },
        `modinfo captured for ${infos.length} modules`,
        [],
      ),
      54: makeFeature(
        unsigned.length ? 'warning' : 'ok',
        { unsigned: unsigned.map(u => u.name), sampled: infos.length },
        unsigned.length
          ? `${unsigned.length}/${infos.length} sampled modules lack signature metadata`
          : 'Sampled modules show signing metadata',
        unsigned.length ? ['Prefer signed in-tree modules; audit DKMS/out-of-tree builds'] : [],
      ),
    },
  };
}

export async function inspectDkmsStatus() {
  const status = await cmd('dkms', ['status'], 15_000);
  const parsed = parseDkmsStatus(status ?? '');
  const available = status != null;
  return {
    available,
    features: {
      51: makeFeature(
        available ? (parsed.broken.length ? 'warning' : 'ok') : 'unavailable',
        parsed,
        available
          ? `DKMS: ${parsed.total} module/kernel pairs`
          : 'dkms not installed',
        parsed.broken.length ? ['Rebuild DKMS modules: dkms autoinstall — guidance only'] : [],
      ),
    },
  };
}

export async function inspectModprobePolicy() {
  const entries = await listModprobeEntries();
  const blacklists = entries.filter(e => e.type === 'blacklist');
  const conflicts = detectModprobeConflicts(entries);
  const available = entries.length > 0;
  return {
    available,
    features: {
      52: makeFeature(
        available ? 'ok' : 'info',
        { blacklists: blacklists.slice(0, 20), count: blacklists.length },
        `${blacklists.length} modprobe.d blacklist entries`,
        [],
      ),
      57: makeFeature(
        conflicts.length ? 'warning' : 'ok',
        { conflicts },
        conflicts.length
          ? `${conflicts.length} modprobe.d conflicts detected`
          : 'No modprobe.d option conflicts',
        conflicts.length ? ['Consolidate duplicate blacklist/options drop-ins — guidance only'] : [],
      ),
    },
  };
}

export async function inspectModuleParameters() {
  const lsmod = await cmd('lsmod', [], 8000);
  const modules = parseLsmod(lsmod ?? '').slice(0, 5);
  const params = [];
  for (const mod of modules) {
    const sysfs = await readSys(`/sys/module/${mod}/parameters`);
    if (!sysfs) continue;
    try {
      const names = (await fs.readdir(`/sys/module/${mod}/parameters`)).slice(0, 8);
      const values = {};
      for (const name of names) {
        values[name] = await readSys(`/sys/module/${mod}/parameters/${name}`);
      }
      params.push({ module: mod, values });
    } catch { /* ignore */ }
  }
  const lockdown = await readSys('/sys/kernel/security/lockdown');
  const modulesDisabled = await readSys('/proc/sys/kernel/modules_disabled');
  const available = params.length > 0 || lockdown != null;
  return {
    available,
    features: {
      53: makeFeature(
        params.length ? 'ok' : 'info',
        { params, lockdown, modulesDisabled },
        `${params.length} modules with sysfs parameters sampled`,
        modulesDisabled === '1' ? ['kernel.modules_disabled=1 — no further module loads allowed'] : [],
      ),
    },
  };
}

export async function inspectModuleDriftAndUnload() {
  const lsmod = await cmd('lsmod', [], 8000);
  const modules = parseLsmodDetailed(lsmod ?? '');
  const names = modules.map(m => m.name);
  const suggestions = suggestModuleBlacklists(names, {
    hasNvidiaDriver: Boolean(await cmd('which', ['nvidia-smi'])),
    hasFloppy: names.includes('floppy'),
  });
  const unload = assessModuleUnloadSafety(modules);
  const available = lsmod != null;
  return {
    available,
    features: {
      55: makeFeature(
        suggestions.length ? 'info' : 'ok',
        { suggestions, candidates: MODULE_BLACKLIST_CANDIDATES.map(c => c.module) },
        suggestions.length
          ? `${suggestions.length} out-of-tree/blacklist candidate(s)`
          : 'No module/package drift candidates in heuristics',
        suggestions.map(s => s.reason),
      ),
      58: makeFeature(
        unload.critical.length ? 'warning' : 'ok',
        unload,
        unload.critical.length
          ? `Unload unsafe for critical modules: ${unload.critical.join(', ')}`
          : `${unload.safeCandidates.length} unused modules — blacklist only after validation`,
        [unload.guidance],
      ),
    },
  };
}

export async function collectKernelModuleIntelligence() {
  const parts = await Promise.all([
    inspectLsmodInventory(),
    inspectModinfoSample(),
    inspectDkmsStatus(),
    inspectModprobePolicy(),
    inspectModuleParameters(),
    inspectModuleDriftAndUnload(),
  ]);
  return mergeCollectorResults(...parts);
}