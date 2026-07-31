// Landlock & unprivileged sandboxing — features 1–12.
// Async collectors extracted from landlock-intelligence.ts.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature, listProcPids, readProcPid,
} from './helpers.js';
import {
  parseLandlockAbiFromLsm,
  layersForAbi,
  parseIslandToml,
  estimateRulesetEntries,
  scoreSandboxDepth,
} from './landlock-pure.js';

/** Kernel version → estimated Landlock ABI (first matching threshold wins). */
const ABI_THRESHOLDS: readonly { readonly major: number; readonly minor: number; readonly abi: number }[] = [
  { major: 6, minor: 15, abi: 7 },
  { major: 6, minor: 10, abi: 6 },
  { major: 6, minor: 7, abi: 4 },
  { major: 6, minor: 2, abi: 3 },
  { major: 5, minor: 19, abi: 2 },
];

function estimateAbiFromKernel(uname: string | null): number {
  const m = /^(\d+)\.(\d+)/.exec(uname ?? '');
  const major = Number(m?.[1] ?? 0);
  const minor = Number(m?.[2] ?? 0);
  const hit = ABI_THRESHOLDS.find(t => major > t.major || (major === t.major && minor >= t.minor));
  return hit?.abi ?? 1;
}

export async function detectLandlockAbi() {
  // Probe: lsm list + optional /proc/sys or bpf; ABI version often via uname heuristic.
  const lsm = await readSys('/sys/kernel/security/lsm');
  const { hasLandlock, lsms } = parseLandlockAbiFromLsm(lsm ?? '');
  const uname = await cmd('uname', ['-r']);
  const abi = hasLandlock ? estimateAbiFromKernel(uname) : null;
  const layers = layersForAbi(abi ?? 0);
  return {
    abi,
    available: hasLandlock,
    features: {
      1: makeFeature(
        hasLandlock ? 'ok' : 'unavailable',
        { abi, layers, lsms, kernel: uname?.trim() ?? null },
        hasLandlock
          ? `Landlock present (estimated ABI ${abi}): layers ${layers.join(', ')}`
          : 'Landlock LSM not loaded — enable CONFIG_SECURITY_LANDLOCK / boot with landlock in lsm=',
        hasLandlock ? [] : ['Add landlock to kernel.lsm boot parameter if built as module/stackable'],
      ),
    },
  };
}

function islandProfileDirs(home: string): string[] {
  return [
    path.join(home, '.config/island'),
    path.join(home, '.config/island/profiles'),
    '/etc/island',
    '/usr/share/island/profiles',
  ];
}

async function listIslandProfilePaths(dirs: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const dir of dirs) {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!/\.(toml|island)$/i.test(name) && !name.includes('island')) continue;
      files.push(path.join(dir, name));
    }
  }
  return files;
}

async function loadIslandProfile(full: string, currentAbi: number) {
  const text = await fs.readFile(full, 'utf8');
  const parsed = parseIslandToml(text);
  const stale = parsed.abi !== null && Number.isFinite(parsed.abi) && currentAbi > 0 && parsed.abi < currentAbi;
  return { path: full, ...parsed, stale };
}

export async function browseIslandProfiles() {
  const dirs = islandProfileDirs(os.homedir());
  const abiFromLsm = await detectLandlockAbi();
  const currentAbi = abiFromLsm.abi ?? 0;
  const profiles: Array<ReturnType<typeof parseIslandToml> & { readonly path: string; readonly stale: boolean }> = [];
  for (const full of await listIslandProfilePaths(dirs)) {
    try {
      profiles.push(await loadIslandProfile(full, currentAbi));
    } catch {
      /* skip unreadable / invalid profile */
    }
  }
  const staleCount = profiles.filter(p => p.stale).length;
  return {
    available: true,
    features: {
      2: makeFeature(
        profiles.length ? (staleCount ? 'warning' : 'ok') : 'info',
        { profiles: profiles.slice(0, 40), scannedDirs: dirs, currentAbi },
        profiles.length
          ? `${profiles.length} island profile(s); ${staleCount} stale vs ABI ${currentAbi}`
          : 'No .island/.toml profiles found under ~/.config/island or /etc/island',
        staleCount ? ['Update stale profiles to current Landlock ABI layers'] : [],
      ),
    },
  };
}

export async function sandboxDepthSample() {
  const pids = await listProcPids({ max: 80 });
  const samples = [];
  for (const pid of pids.slice(0, 40)) {
    const status = await readProcPid(pid, 'status');
    if (!status) continue;
    const nnp = /NoNewPrivs:\s*(\d+)/i.exec(status)?.[1] === '1';
    const seccomp = Number.parseInt(/Seccomp:\s*(\d+)/i.exec(status)?.[1] ?? '0', 10);
    const name = /Name:\s*(\S+)/i.exec(status)?.[1] ?? String(pid);
    // attr/* and ns/* are allowed by safe-path (not PROC_ESCAPE). Prefer
    // readlink for namespace nodes — they are symlinks, not readable files.
    const ctx = await readProcPid(pid, 'attr/current')
      ?? await readProcPid(pid, 'attr/apparmor/current');
    let nsUser = null;
    try {
      nsUser = await fs.readlink(path.posix.join('/proc', String(pid), 'ns/user'));
    } catch {
      nsUser = null;
    }
    const depth = scoreSandboxDepth({
      landlock: false, // not exposed per-process in /proc on most kernels
      seccomp: seccomp > 0,
      mac: Boolean(ctx && ctx !== 'kernel' && !/unconfined/i.test(ctx)),
      namespaces: Boolean(nsUser),
      nnp,
    });
    samples.push({ pid, name, seccomp, nnp, context: ctx, ...depth });
  }
  samples.sort((a, b) => a.score - b.score);
  const shallow = samples.filter(s => s.score <= 1).slice(0, 10);
  return {
    available: samples.length > 0,
    features: {
      8: makeFeature(
        shallow.length ? 'warning' : 'ok',
        { samples: samples.slice(0, 25), shallow },
        `${samples.length} processes scored; ${shallow.length} with depth ≤1`,
        shallow.slice(0, 3).map(s => `Harden ${s.name} (pid ${s.pid}): missing ${s.missing.join(', ')}`),
      ),
    },
  };
}

export async function rulesetSizeEstimate() {
  // Prefer /proc/self/limits over shell ulimit (no bash -c).
  const limits = await readSys('/proc/self/limits');
  const nofileLine = String(limits ?? '').split('\n').find(l => /Max open files/i.test(l));
  const soft = nofileLine?.trim().split(/\s{2,}|\t+/).filter(Boolean)?.[1];
  const limit = Number.parseInt(soft ?? '', 10) || 1024;
  // Sample /usr tree depth lightly via find -maxdepth
  const findOut = await cmd('find', ['/usr', '-maxdepth', '2', '-type', 'd'], 8_000);
  const dirs = findOut ? findOut.split('\n').filter(Boolean).length : 0;
  const est = estimateRulesetEntries({ dirs, files: dirs * 20 });
  const nearLimit = est.entries > limit * 0.8;
  return {
    available: true,
    features: {
      9: makeFeature(
        nearLimit ? 'warning' : 'ok',
        { rlimitNofile: limit, estimate: est, sampleRoot: '/usr maxdepth=2' },
        `Estimated ~${est.entries} Landlock ruleset entries (RLIMIT_NOFILE=${limit})`,
        nearLimit ? ['Raise RLIMIT_NOFILE or coarsen path-beneath prefixes before applying dense policies'] : [],
      ),
    },
  };
}
