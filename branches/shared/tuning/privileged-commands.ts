/**
 * Single source of truth for privileged binary allowlists.
 * sensitive-auth validates the broad set; tuning-service is a strict subset
 * for its direct pkexec path (CRIT-01: dual allowlists must not drift).
 */

/** Full allowlist used by SensitiveAuthSession / validatePrivilegedInvocation. */
export const ALLOWED_PRIVILEGED_COMMANDS = Object.freeze(new Set([
  'systemctl', 'sysctl', 'journalctl', 'udevadm', 'coredumpctl',
  'mkdir', 'cp', 'chmod', 'mount', 'umount',
  'restorecon', 'setsebool',
  'dracut', 'kernel-install', 'grubby',
  'renice', 'ionice', 'cpulimit', 'chrt', 'taskset',
  'ryzenadj', 'fwupdmgr',
  // Package / container ops only with fixed argv shapes in validatePrivilegedInvocation.
  'rpm', 'dpkg', 'dnf', 'flatpak', 'docker',
  'bash', 'sh',
  'true', // pkexec auth probe
  'iw', 'ethtool',
]));

/**
 * Narrow set for TuningService.runPrivilegedFile — only binaries that path
 * actually invokes. Must be a subset of ALLOWED_PRIVILEGED_COMMANDS.
 */
export const TUNING_PRIVILEGED_COMMANDS = Object.freeze(new Set([
  'systemctl', 'sysctl', 'sh', 'iw', 'ethtool',
]));

for (const cmd of TUNING_PRIVILEGED_COMMANDS) {
  if (!ALLOWED_PRIVILEGED_COMMANDS.has(cmd)) {
    throw new Error(`TUNING_PRIVILEGED_COMMANDS contains non-allowlisted binary: ${cmd}`);
  }
}

/** Absolute pkexec path preferred to reduce PATH hijack risk. */
export const PKEXEC_PATH = '/usr/bin/pkexec';
