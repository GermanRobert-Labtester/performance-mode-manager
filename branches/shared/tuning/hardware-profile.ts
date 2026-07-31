// The hardware profile that travels with a configuration export.
//
// Its only job is to let an import warn honestly: "this profile was built for an
// AMD Barcelo APU; you have an Intel Core i7, so the GPU power limits will be
// ignored". That means every field is best-effort and nullable — a profile with
// unknown fields produces fewer warnings, which is the right failure direction.
// A *wrong* field would produce a confident, wrong warning, so every parser
// returns null rather than guessing.
//
// monitor-service already reads some of this, but only for display: sysInfo
// carries the PRETTY_NAME ("Fedora Linux 44 (KDE Plasma Desktop Edition)"),
// which cannot be compared across machines, and it exposes no vendor at all.
// These are the machine-readable equivalents.

import os from 'os';
import fsPromises from 'fs/promises';

// Matched against os.cpus()[0].model and against /proc/cpuinfo vendor_id, so
// both "AMD Ryzen 5 7530U" and "AuthenticAMD" resolve.
export type CpuVendor = 'amd' | 'intel' | 'arm';
export type GpuVendor = 'amd' | 'nvidia' | 'intel';

interface CpuVendorPattern { readonly vendor: CpuVendor; readonly pattern: RegExp }

const CPU_VENDOR_PATTERNS: readonly CpuVendorPattern[] = [
  { vendor: 'amd', pattern: /\bAMD\b|AuthenticAMD|\bRyzen\b|\bEPYC\b|\bAthlon\b/i },
  { vendor: 'intel', pattern: /\bIntel\b|GenuineIntel|\bXeon\b|\bPentium\b|\bCeleron\b/i },
  { vendor: 'arm', pattern: /\bARM\b|\bCortex-|\bApple M\d|\bAmpere\b|\bSnapdragon\b/i }
];

// PCI vendor ids, as exposed by /sys/class/drm/card*/device/vendor.
const PCI_VENDORS: Readonly<Record<string, GpuVendor>> = Object.freeze({
  '1002': 'amd',
  '10de': 'nvidia',
  '8086': 'intel'
});

// Only cardN — not cardN-eDP-1 (a connector) or renderD128 (a render node).
// Those have no device/vendor to read.
const DRM_CARD = /^card\d+$/;

/** @returns {'amd'|'intel'|'arm'|null} */
export function parseCpuVendor(model: unknown): CpuVendor | null {
  if (typeof model !== 'string' || model === '') return null;
  for (const { vendor, pattern } of CPU_VENDOR_PATTERNS) {
    if (pattern.test(model)) return vendor;
  }
  return null;
}

/**
 * The machine-readable distro id from /etc/os-release ("fedora", "debian").
 *
 * Anchored per line so ID_LIKE= and VERSION_ID= cannot be mistaken for ID= —
 * a naive /ID=/ reports "debian" for Ubuntu, whose file carries ID_LIKE=debian.
 *
 * @returns {string | null}
 */
export function parseDistroId(text: unknown): string | null {
  if (typeof text !== 'string' || text === '') return null;
  const match = /^ID=(.*)$/m.exec(text.replace(/\r/g, ''));
  if (!match) return null;
  const value = match[1].trim().replace(/^["']|["']$/g, '');
  return value === '' ? null : value;
}

/** @returns {'amd'|'nvidia'|'intel'|null} */
export function pciVendorToName(id: unknown): GpuVendor | null {
  if (typeof id !== 'string') return null;
  const normalized = id.trim().toLowerCase().replace(/^0x/, '');
  return PCI_VENDORS[normalized] ?? null;
}

/**
 * Collect the profile.
 *
 * The filesystem is injected so this is testable without one, and so a probe
 * failure is an ordinary code path rather than something only reproducible on a
 * machine without sysfs.
 *
 * @returns {Promise<object>} never throws; unknown fields are null.
 */
export interface HardwareProfile {
  readonly cpuModel: string | null;
  readonly cpuVendor: CpuVendor | null;
  readonly cpuCores: number;
  readonly totalMemoryBytes: number;
  readonly arch: string;
  distroId: string | null;
  gpuVendor: GpuVendor | null;
}

type ReadTextFile = (file: string) => Promise<string>;
type ReadDirectory = (directory: string) => Promise<string[]>;

export async function collectHardwareProfile({
  readFile,
  readDir,
}: { readonly readFile?: ReadTextFile; readonly readDir?: ReadDirectory } = {}): Promise<HardwareProfile> {
  const read = readFile ?? (file => fsPromises.readFile(file, 'utf8'));
  const list = readDir ?? (dir => fsPromises.readdir(dir));

  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() ?? null;

  const profile: HardwareProfile = {
    cpuModel,
    cpuVendor: parseCpuVendor(cpuModel),
    cpuCores: cpus.length,
    totalMemoryBytes: os.totalmem(),
    arch: os.arch(),
    distroId: null,
    gpuVendor: null
  };

  try {
    profile.distroId = parseDistroId(await read('/etc/os-release'));
  } catch {
    // No os-release (a container, a non-Linux dev box): leave it unknown.
  }

  try {
    const entries = await list('/sys/class/drm');
    for (const entry of entries.filter(name => DRM_CARD.test(name))) {
      try {
        const vendor = pciVendorToName(await read(`/sys/class/drm/${entry}/device/vendor`));
        // First card wins. On a hybrid-graphics laptop that is the integrated
        // GPU, which is the one whose power settings the app actually touches.
        if (vendor) {
          profile.gpuVendor = vendor;
          break;
        }
      } catch {
        // This card has no readable vendor; try the next.
      }
    }
  } catch {
    // No /sys/class/drm at all: leave the GPU unknown.
  }

  return profile;
}
