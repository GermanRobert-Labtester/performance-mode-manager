// MAC framework abstraction — detects SELinux vs AppArmor and unifies troubleshooting UI.

export function detectMacFramework({ selinuxEnforce, apparmorProfiles = 0, securityfs } = {}) {
  if (selinuxEnforce && selinuxEnforce !== 'unknown' && selinuxEnforce !== 'disabled') {
    return {
      primary: 'selinux',
      label: 'SELinux',
      enforcing: selinuxEnforce === 'enforcing',
      troubleshooting: ['ausearch -m avc -ts recent', 'sealert -a <hash>', 'restorecon -Rv <path>', 'setsebool -P <bool> on'],
    };
  }
  if (apparmorProfiles > 0 || securityfs === 'apparmor') {
    return {
      primary: 'apparmor',
      label: 'AppArmor',
      enforcing: true,
      troubleshooting: ['aa-status', 'journalctl | grep -i apparmor', 'aa-complain <profile>', 'aa-logprof'],
    };
  }
  return {
    primary: 'none',
    label: 'No MAC framework detected',
    enforcing: false,
    troubleshooting: ['Install SELinux (Fedora/RHEL) or AppArmor (Ubuntu) for mandatory access control'],
  };
}

export function buildUnifiedBlockedAppPanel({ framework, selinux, apparmor }) {
  const blocked = [];
  if (framework?.primary === 'selinux' && selinux?.timeline?.topOffenders) {
    for (const o of selinux.timeline.topOffenders.slice(0, 5)) {
      blocked.push({
        process: o.comm,
        count: o.count,
        framework: 'selinux',
        suggestedFix: selinux.fixes?.[0]?.title ?? 'Review AVC denials',
      });
    }
  }
  if (framework?.primary === 'apparmor' && apparmor?.timeline?.topProfiles) {
    for (const p of apparmor.timeline.topProfiles.slice(0, 5)) {
      blocked.push({
        process: p.profile,
        count: p.count,
        framework: 'apparmor',
        suggestedFix: `Train profile ${p.profile}`,
      });
    }
  }
  return { framework, blocked };
}