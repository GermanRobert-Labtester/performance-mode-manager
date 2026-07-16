// Developer toolchain intelligence — features 145–158.

import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import { parseCcacheStats, adviseCcache } from '../monitoring/compiler-cache-intelligence.js';

export { parseCcacheStats, adviseCcache };

export function parseCargoVersion(text) {
  const rustc = /rustc\s+(\S+)/.exec(text ?? '')?.[1];
  const cargo = /cargo\s+(\S+)/.exec(text ?? '')?.[1];
  return { rustc, cargo };
}

export function parseLddMissing(text) {
  const missing = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\S+)\s+=>\s+not found/.exec(line);
    if (match) missing.push(match[1]);
  }
  return missing;
}

export function parseReadelfSecurity(text) {
  return {
    relro: /RELRO|Partial RELRO|Full RELRO/i.exec(text ?? '')?.[0] ?? null,
    pie: /Type:\s+DYN.*PIE|Position-Independent/i.test(text ?? ''),
    nx: /GNU_STACK.*RWE/.test(text ?? '') ? false : true,
  };
}

export function parsePkgConfigPath(text) {
  return String(text ?? '').split(':').filter(Boolean);
}

export function parseCrossGccList(text) {
  const compilers = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /(gcc|g\+\+)-(\S+)/.exec(line);
    if (match) compilers.push(`${match[1]}-${match[2]}`);
  }
  return [...new Set(compilers)];
}

export function parseRustTargets(text) {
  const targets = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*(\S+)\s+\(/.exec(line.trim());
    if (match) targets.push(match[1]);
  }
  return targets;
}

export function parseGccHardening(text) {
  const flags = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/stack|fortify|pie|relro|ssp/i.test(line)) flags.push(line.trim().slice(0, 100));
  }
  return flags;
}

async function ccacheDashboard() {
  const statsText = await cmd('ccache', ['--show-stats']);
  const stats = parseCcacheStats(statsText ?? '');
  const conf = await readSys(`${process.env.HOME}/.ccache/ccache.conf`);
  const meminfo = await readSys('/proc/meminfo');
  const memAvail = /MemAvailable:\s*(\d+)/.exec(meminfo ?? '')?.[1];
  const freeGb = memAvail ? Number.parseInt(memAvail, 10) / 1024 / 1024 : null;
  const advice = adviseCcache({ ...stats, freeGb });
  const available = statsText != null;
  const hitPct = stats.hitRate != null ? Math.round(stats.hitRate * 100) : null;
  return {
    available,
    features: {
      145: makeFeature(
        stats.hitRate != null ? (stats.hitRate < 0.5 ? 'warning' : 'ok') : 'info',
        { stats, hitPct },
        hitPct != null ? `ccache hit rate ${hitPct}%` : 'ccache stats unavailable',
        stats.hitRate != null && stats.hitRate < 0.5
          ? ['Wrap gcc/g++ with ccache; stabilize build paths for better hits']
          : [],
      ),
      146: makeFeature(
        advice.length ? 'warning' : 'ok',
        { advice, configSnippet: conf?.trim().slice(0, 200) },
        advice.length ? advice[0] : 'ccache capacity within recommended bounds',
        advice,
      ),
    },
  };
}

async function rustToolchain() {
  const rustcOut = await cmd('rustc', ['--version']);
  const cargoOut = await cmd('cargo', ['--version']);
  const cargoVer = parseCargoVersion(`${rustcOut ?? ''}\n${cargoOut ?? ''}`);
  const profile = await readSys(`${process.env.HOME}/.cargo/config.toml`);
  const targets = parseRustTargets(await cmd('rustup', ['target', 'list', '--installed']) ?? '');
  const available = cargoVer.rustc != null || cargoVer.cargo != null;
  return {
    available,
    features: {
      147: makeFeature(
        profile ? 'info' : 'ok',
        { hasCargoConfig: Boolean(profile), profileHint: profile?.trim().slice(0, 200) },
        profile ? 'Custom cargo config detected' : 'Default cargo build profile',
        profile ? ['Review [profile.release] lto/codegen-units for compile vs runtime tradeoffs'] : [],
      ),
      148: makeFeature(
        cargoVer.rustc ? 'ok' : 'unavailable',
        cargoVer,
        cargoVer.rustc ? `rustc ${cargoVer.rustc}` : 'Rust toolchain not installed',
        [],
      ),
      157: makeFeature(
        targets.length ? 'ok' : 'info',
        { targets },
        targets.length ? `${targets.length} rust targets installed` : 'No cross-compilation targets',
        [],
      ),
    },
  };
}

async function linkerAndHeaders() {
  const sampleBin = await cmd('which', ['bash']);
  const ldd = parseLddMissing(sampleBin ? await cmd('ldd', [sampleBin.trim()]) ?? '' : '');
  const readelf = sampleBin
    ? parseReadelfSecurity(await cmd('readelf', ['-l', '-d', sampleBin.trim()]) ?? '')
    : {};
  const kernelDir = await cmd('uname', ['-r']);
  const kver = kernelDir?.trim();
  const headersPath = kver ? `/usr/src/kernels/${kver}` : null;
  let headersExist = false;
  if (headersPath) {
    try {
      await fs.access(headersPath);
      headersExist = true;
    } catch { /* missing */ }
  }
  const glibcDevel = await cmd('rpm', ['-q', 'glibc-devel']);
  const buildEssential = glibcDevel ?? await cmd('dpkg', ['-l', 'build-essential']);
  const available = sampleBin != null || headersExist || buildEssential != null;
  return {
    available,
    features: {
      149: makeFeature(
        ldd.length ? 'error' : 'ok',
        { sample: sampleBin?.trim(), missing: ldd },
        ldd.length ? `${ldd.length} missing libraries on ${sampleBin?.trim()}` : 'No missing shared libraries on sample binary',
        ldd.map(lib => `Install package providing ${lib}`),
      ),
      150: makeFeature(
        readelf.relro ? 'ok' : 'info',
        readelf,
        readelf.relro ? `Binary hardening: ${readelf.relro}` : 'readelf security audit unavailable',
        !readelf.pie ? ['Build with -fPIE -pie for ASLR effectiveness'] : [],
      ),
      151: makeFeature(
        headersExist ? 'ok' : 'warning',
        { kernelVersion: kver, headersPath, headersExist },
        headersExist ? `Kernel headers present for ${kver}` : 'Kernel headers missing for running kernel',
        headersExist ? [] : [`Install kernel-devel-${kver} or linux-headers-$(uname -r)`],
      ),
      152: makeFeature(
        buildEssential != null ? 'ok' : 'warning',
        { glibcDevel: Boolean(glibcDevel), buildEssential: Boolean(buildEssential) },
        buildEssential != null ? 'C library headers / build-essential installed' : 'Build headers meta-package missing',
        buildEssential == null ? ['Install gcc/g++ make and glibc-devel or build-essential'] : [],
      ),
    },
  };
}

async function crossGccAndPkgConfig() {
  const crossList = parseCrossGccList(await cmd('sh', ['-c', 'ls /usr/bin/*-gcc /usr/bin/*-g++ 2>/dev/null | head -40']) ?? '');
  const pkgPath = parsePkgConfigPath(process.env.PKG_CONFIG_PATH ?? '/usr/lib64/pkgconfig:/usr/lib/pkgconfig:/usr/share/pkgconfig');
  const pkgCheck = await cmd('pkg-config', ['--version']);
  const debugInfo = await cmd('rpm', ['-qa', 'debuginfo-install']);
  const gccHardening = parseGccHardening(await cmd('gcc', ['-Q', '--help=target']) ?? '');
  const staleHint = await cmd('dnf', ['repoquery', '--installonly']);
  const available = crossList.length > 0 || pkgCheck != null;
  return {
    available,
    features: {
      153: makeFeature(
        crossList.length ? 'ok' : 'info',
        { crossGcc: crossList.slice(0, 16) },
        crossList.length ? `${crossList.length} cross-compiler(s) installed` : 'No cross-gcc toolchains found',
        [],
      ),
      154: makeFeature(
        pkgCheck != null ? 'ok' : 'warning',
        { pkgConfigVersion: pkgCheck?.trim(), pkgPath },
        pkgCheck != null ? `pkg-config ${pkgCheck.trim()}` : 'pkg-config unavailable',
        pkgPath.length < 2 ? ['Set PKG_CONFIG_PATH for custom library prefixes'] : [],
      ),
      155: makeFeature(
        debugInfo != null ? 'info' : 'ok',
        { debuginfoHint: 'debuginfo-install <pkg> or apt install <pkg>-dbgsym' },
        'Debug symbols — install debuginfo for crash resolution',
        ['Use debuginfo-install before profiling production binaries'],
      ),
      156: makeFeature(
        gccHardening.length ? 'ok' : 'info',
        { flags: gccHardening.slice(0, 8) },
        gccHardening.length ? 'GCC hardening flags available' : 'GCC hardening query unavailable',
        ['Build with -D_FORTIFY_SOURCE=2 -fstack-protector-strong'],
      ),
      158: makeFeature(
        staleHint != null ? 'info' : 'ok',
        { staleHint: staleHint?.trim().slice(0, 200) },
        'Build dependency staleness — review orphaned -devel packages',
        ['Run package-cleanup or apt autoremove for stale build deps'],
      ),
    },
  };
}

export async function collectDeveloperToolchainIntelligence() {
  const parts = await Promise.all([
    ccacheDashboard(),
    rustToolchain(),
    linkerAndHeaders(),
    crossGccAndPkgConfig(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}