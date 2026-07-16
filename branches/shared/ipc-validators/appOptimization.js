const SAFE_EXECUTABLE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const SAFE_RULE_ID = /^app-[a-z0-9-]{5,60}$/;

export function asAppOptimisationRuleId(value) {
  return typeof value === 'string' && SAFE_RULE_ID.test(value) ? value : null;
}

export function asAppOptimisationRule(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rawExecutable = typeof value.executable === 'string' ? value.executable.trim() : '';
  if (rawExecutable.includes('/') && (!rawExecutable.startsWith('/') || rawExecutable.split('/').includes('..'))) return null;
  const executable = rawExecutable.split('/').pop();
  if (!SAFE_EXECUTABLE.test(executable)) return null;
  // The service performs the complete schema validation. IPC only limits the
  // cross-process object to a small, JSON-shaped payload.
  return JSON.parse(JSON.stringify(value));
}

/** Units that must never receive PMM LD_PRELOAD / affinity drop-ins. */
const FORBIDDEN_SYSTEM_UNITS = new Set([
  'sshd.service', 'ssh.service', 'gdm.service', 'gdm3.service', 'sddm.service',
  'lightdm.service', 'display-manager.service', 'dbus.service', 'dbus-broker.service',
  'polkit.service', 'NetworkManager.service', 'systemd-logind.service',
  'systemd-udevd.service', 'systemd-journald.service', 'systemd-resolved.service',
  'firewalld.service', 'nftables.service', 'auditd.service', 'cron.service',
  'crond.service', 'user@.service',
]);

export function asSystemdServiceUnit(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9@_.-]+\.service$/.test(value)) return null;
  if (value.length > 128) return null;
  if (FORBIDDEN_SYSTEM_UNITS.has(value)) return null;
  // Block template/system critical prefixes
  if (/^(systemd-|dbus|polkit|sshd|gdm|sddm|lightdm|firewall|audit)/i.test(value)) return null;
  return value;
}
