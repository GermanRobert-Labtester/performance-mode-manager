// Privileged shell-chain and package-shape allowlisting (part 2).

/**
 * Leading commands permitted in generic internal `sh|bash -c` chains — the
 * /etc snapshot mirror (mkdir/cp) and the Debian grub editor (sed/update-grub),
 * plus `true` for `|| true` tails. Everything else must match a fixed known
 * shape (oom_score_adj echo, zram compact loop) or is rejected.
 */
const SHELL_CHAIN_COMMANDS = Object.freeze(new Set([
  'mkdir', 'cp', 'sed', 'update-grub', 'true',
]));

function isMkdirSegment(cleaned: string): boolean {
  return /^mkdir\s+-p\s+('[^']+'|"[^"]+"|\S+)$/.test(cleaned)
    && /performance-mode-manager/.test(cleaned)
    && !/\.\./.test(cleaned);
}

function isCpSegment(cleaned: string): boolean {
  const hasArchive = /(?:^|\s)-a(?:\s|$)/.test(cleaned);
  const hasParents = /(?:^|\s)--parents(?:\s|$)/.test(cleaned);
  if (!hasArchive || !hasParents) return false;
  const inConfig = /performance-mode-manager/.test(cleaned);
  const safePath = !/\.\./.test(cleaned) && !/\/etc\/(passwd|shadow|sudoers)/.test(cleaned);
  return inConfig && safePath;
}

function isSedSegment(cleaned: string): boolean {
  const targetsGrub = /\/etc\/default\/grub\s*$/.test(cleaned);
  const hasInPlace = /(?:^|\s)-i(?:\s|$|-)/.test(cleaned);
  if (!targetsGrub || !hasInPlace) return false;
  return !/\/etc\/(passwd|shadow|sudoers)/.test(cleaned);
}

/**
 * Per-segment argument constraints for generic shell chains (M-04).
 * First-word-only checks accepted `sed … /etc/passwd && true` and
 * `cp /etc/shadow /tmp/x && true`; each command now has a tight shape.
 */
function isAllowedShellSegment(segment: string): boolean {
  // Strip trailing stderr redirects used by the etc-mirror script.
  const cleaned = segment
    .replace(/\s+\d*>&\d+\s*$/, '')
    .replace(/\s+\d*>\s*\/dev\/null\s*$/, '')
    .trim();
  if (!cleaned) return false;
  const first = cleaned.split(/\s+/, 1)[0];
  if (!first || !SHELL_CHAIN_COMMANDS.has(first)) return false;

  const handlers: Record<string, () => boolean> = {
    true: () => cleaned === 'true',
    'update-grub': () => cleaned === 'update-grub',
    mkdir: () => isMkdirSegment(cleaned),
    cp: () => isCpSegment(cleaned),
    sed: () => isSedSegment(cleaned),
  };
  return handlers[first]?.() ?? false;
}

export function isAllowedShellChain(script: string): boolean {
  // Generic chains are single-line && / || sequences; newlines and semicolons
  // only appear in the fixed known shapes handled before this check.
  if (/[\r\n;]/.test(script)) return false;
  // No expansion of any kind. $( and backticks are already rejected for every
  // script upstream; this additionally blocks bare variable expansion
  // ($HOME-style), which first-word checks would let through as an argument.
  if (/[$`]/.test(script)) return false;
  const segments = script.split(/&&|\|\|/);
  return segments.every(segment => isAllowedShellSegment(segment.trim()));
}

function isDnfCleanAll(args: string[]): boolean {
  return args.length === 2 && args[0] === 'clean' && args[1] === 'all';
}

function isFlatpakUninstallUnused(args: string[]): boolean {
  const rightLength = args.length === 3;
  const isUninstall = args[0] === 'uninstall' && args[1] === '--unused';
  return rightLength && isUninstall && args[2] === '-y';
}

function isDockerSystemPrune(args: string[]): boolean {
  const rightLength = args.length === 4;
  const isSystemPrune = args[0] === 'system' && args[1] === 'prune';
  return rightLength && isSystemPrune && args[2] === '-af' && args[3] === '--volumes';
}

function isPkgVerify(args: string[]): boolean {
  const rightLength = args.length === 2 && args[0] === '-V';
  const safeName = /^[A-Za-z0-9._+-]+$/.test(args[1] ?? '');
  return rightLength && safeName;
}

export function packageShapeError(base: string, safeArgs: string[]): string | null {
  if (base === 'dnf') {
    return isDnfCleanAll(safeArgs) ? null : 'dnf privileged shape not allowlisted (clean all only)';
  }
  if (base === 'flatpak') {
    return isFlatpakUninstallUnused(safeArgs) ? null : 'flatpak privileged shape not allowlisted';
  }
  if (base === 'docker') {
    return isDockerSystemPrune(safeArgs)
      ? null
      : 'docker privileged shape not allowlisted (system prune only)';
  }
  if (base === 'rpm' || base === 'dpkg') {
    return isPkgVerify(safeArgs)
      ? null
      : `${base} privileged shape not allowlisted (-V <pkg> only)`;
  }
  return null;
}
