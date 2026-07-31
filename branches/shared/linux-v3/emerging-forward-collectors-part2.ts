// Emerging-forward collectors (part 2).
import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature, readKernelConfig, parseKeyValueColon,
} from './helpers.js';
import { detectDistro } from './distro-abstraction.js';
import { parseAndEvaluateManifest } from './feature-manifest.js';
import {
  parseThpPolicy,
  rankEtcHits,
  semanticMatchScore,
  ETC_SAMPLE_FILES,
  type EtcHit,
} from './emerging-forward-pure.js';

export async function inspectKsm() {
  const run = await readSys('/sys/kernel/mm/ksm/run');
  const pages = await readSys('/sys/kernel/mm/ksm/pages_shared');
  const available = run != null;
  const enabled = run === '1';
  return {
    available,
    features: {
      185: makeFeature(
        available ? 'info' : 'unavailable',
        { run, pages_shared: pages },
        enabled ? `KSM running — ${pages ?? 0} pages shared` : 'KSM disabled (typical for desktops)',
        enabled ? ['KSM adds CPU overhead — disable on latency-sensitive hosts'] : [],
      ),
    },
  };
}
export async function inspectThp() {
  const enabled = await readSys('/sys/kernel/mm/transparent_hugepage/enabled');
  const defrag = await readSys('/sys/kernel/mm/transparent_hugepage/defrag');
  const policy = parseThpPolicy(enabled);
  const available = enabled != null;
  const desktopFriendly = policy === 'madvise' || policy === 'never';
  return {
    available,
    features: {
      186: makeFeature(
        available ? (desktopFriendly ? 'ok' : 'warning') : 'unavailable',
        { enabled: policy, defrag: defrag?.trim() ?? null },
        available ? `THP policy: ${policy}` : 'THP sysfs unavailable',
        !desktopFriendly ? ['Consider THP=madvise for lower latency jitter'] : [],
      ),
    },
  };
}
export async function inspectNspawn() {
  const list = await cmd('machinectl', ['list', '--no-legend', '--no-pager']);
  const count = (list ?? '').split('\n').filter(l => l.trim()).length;
  const available = list != null;
  return {
    available,
    features: {
      187: makeFeature(
        available ? 'ok' : 'unavailable',
        { machineCount: count },
        available ? `${count} systemd-nspawn/machinectl machines` : 'machinectl unavailable',
        [],
      ),
    },
  };
}
export async function semanticEtcSearch(query: string = 'swappiness', { maxFiles = 5 }: { readonly maxFiles?: number } = {}) {
  const hits: EtcHit[] = [];
  const firstTerm = query.split(' ')[0]?.toLowerCase() ?? '';
  for (const file of ETC_SAMPLE_FILES) {
    try {
      const text = await fs.readFile(file, 'utf8');
      const score = semanticMatchScore(query, text);
      if (score > 0) hits.push({
        file,
        score,
        excerpt: text.split('\n').find(line => firstTerm !== '' && line.toLowerCase().includes(firstTerm)) ?? null,
      });
    } catch { /* skip unreadable */ }
  }
  const ranked = rankEtcHits(hits).slice(0, maxFiles);
  const available = ranked.length > 0;
  return {
    available,
    features: {
      188: makeFeature(
        available ? 'ok' : 'info',
        { query, hits: ranked },
        available
          ? `Semantic /etc search found ${ranked.length} hits for "${query}"`
          : `No /etc hits for "${query}" in sample set`,
        available ? [] : ['Expand etc search corpus or run with broader query'],
      ),
    },
  };
}
export async function inspectFutexFeatures() {
  const config = await readKernelConfig();
  const hasFutex2 = /CONFIG_FUTEX=y/m.test(config ?? '');
  const available = config != null;
  return {
    available,
    features: {
      189: makeFeature(
        'info',
        { futex: hasFutex2 },
        'Futex2 userspace API availability varies by glibc/kernel — verify runtime needs',
        [],
      ),
    },
  };
}
export async function inspectMglru() {
  const vmstat = await cmd('cat', ['/proc/vmstat']);
  const hasMglru = /lru_/.test(vmstat ?? '') || /CONFIG_LRU_GEN=y/.test(await readKernelConfig() ?? '');
  const available = vmstat != null;
  return {
    available,
    features: {
      190: makeFeature(
        hasMglru ? 'ok' : 'info',
        { mglruHint: hasMglru },
        hasMglru ? 'MGLRU / LRU generation signals present' : 'MGLRU not detected — kernel may use classic LRU',
        [],
      ),
    },
  };
}
export async function inspectOomGroup() {
  const cgroupRoot = '/sys/fs/cgroup/user.slice';
  let hasOomGroup = false;
  try {
    const text = await fs.readFile(path.join(cgroupRoot, 'cgroup.controllers'), 'utf8');
    hasOomGroup = text.includes('memory');
    const events = await readSys(path.join(cgroupRoot, 'memory.events'));
    if (events) hasOomGroup = true;
  } catch { /* cgroup v1 or permission */ }
  const available = hasOomGroup;
  return {
    available,
    features: {
      191: makeFeature(
        available ? 'ok' : 'info',
        { cgroupRoot, memoryController: hasOomGroup },
        available ? 'cgroup v2 memory controller available for oom.group' : 'cgroup v2 memory hints unavailable',
        available ? [] : ['Migrate to unified cgroup v2 for memory.oom.group'],
      ),
    },
  };
}
export async function inspectPsiStack() {
  const cpu = await readSys('/proc/pressure/cpu');
  const mem = await readSys('/proc/pressure/memory');
  const io = await readSys('/proc/pressure/io');
  const available = Boolean(cpu || mem || io);
  return {
    available,
    features: {
      192: makeFeature(
        available ? 'ok' : 'unavailable',
        {
          cpu: parseKeyValueColon(cpu ?? ''),
          memory: parseKeyValueColon(mem ?? ''),
          io: parseKeyValueColon(io ?? ''),
        },
        available ? 'PSI cpu/memory/io available' : 'PSI interfaces unavailable',
        [],
      ),
    },
  };
}
export async function inspectZstdModule() {
  const config = await readKernelConfig();
  const hasZstd = /CONFIG_MODULE_COMPRESS_ZSTD=y/m.test(config ?? '');
  const available = config != null;
  return {
    available,
    features: {
      193: makeFeature(
        hasZstd ? 'ok' : 'info',
        { moduleCompressZstd: hasZstd },
        hasZstd ? 'Kernel built with zstd module compression' : 'zstd module compression not enabled',
        [],
      ),
    },
  };
}
export async function evaluateEmergingManifest() {
  const uname = await cmd('uname', ['-r']);
  const distro = await detectDistro();
  const manifestText = `
[meta]
title = "linux-v3-emerging"
kernel = ">= 5.13"
distros = ["fedora", "debian", "arch"]

[features.landlock]
title = "Landlock sandbox"
kernel = ">= 5.13"

[features.oomd]
title = "systemd-oomd"
distros = ["fedora", "debian"]
`;
  const evaluated = parseAndEvaluateManifest(manifestText, {
    kernel: uname?.trim() ?? '',
    osRelease: distro.osRelease ?? '',
    distro: distro.distro,
  });
  const available = true;
  return {
    available,
    features: {
      194: makeFeature(
        evaluated.compatible ? 'ok' : 'warning',
        evaluated,
        evaluated.compatible
          ? `Manifest compatible with ${distro.prettyName ?? distro.distro}`
          : 'Manifest compatibility gaps detected',
        evaluated.compatible ? [] : [evaluated.kernelCheck.reason, evaluated.distroCheck.reason].filter(Boolean),
      ),
    },
  };
}

