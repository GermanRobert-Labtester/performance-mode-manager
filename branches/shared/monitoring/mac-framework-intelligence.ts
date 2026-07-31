// MAC framework abstraction — detects SELinux vs AppArmor and unifies troubleshooting UI.

export type MacFrameworkId = 'selinux' | 'apparmor' | 'none';

export interface MacFrameworkSnapshot {
  readonly primary: MacFrameworkId;
  readonly label: string;
  readonly enforcing: boolean;
  readonly troubleshooting: readonly string[];
}

export function detectMacFramework({
  selinuxEnforce,
  apparmorProfiles = 0,
  securityfs,
}: { selinuxEnforce?: unknown; apparmorProfiles?: number; securityfs?: unknown } = {}): MacFrameworkSnapshot {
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

interface Offender {
  comm: string;
  count: number;
}

interface AppArmorProfileHit {
  profile: string;
  count: number;
}

export function buildUnifiedBlockedAppPanel({
  framework,
  selinux,
  apparmor,
}: {
  framework?: { primary?: MacFrameworkId };
  selinux?: { timeline?: { topOffenders?: Offender[] }; fixes?: Array<{ title?: string }> };
  apparmor?: { timeline?: { topProfiles?: AppArmorProfileHit[] } };
}) {
  const blocked: Array<{
    process: string;
    count: number;
    framework: 'selinux' | 'apparmor';
    suggestedFix: string;
  }> = [];
  if (framework?.primary === 'selinux' && selinux?.timeline?.topOffenders) {
    for (const offender of selinux.timeline.topOffenders.slice(0, 5)) {
      blocked.push({
        process: offender.comm,
        count: offender.count,
        framework: 'selinux',
        suggestedFix: selinux.fixes?.[0]?.title ?? 'Review AVC denials',
      });
    }
  }
  if (framework?.primary === 'apparmor' && apparmor?.timeline?.topProfiles) {
    for (const profile of apparmor.timeline.topProfiles.slice(0, 5)) {
      blocked.push({
        process: profile.profile,
        count: profile.count,
        framework: 'apparmor',
        suggestedFix: `Train profile ${profile.profile}`,
      });
    }
  }
  return { framework, blocked };
}
