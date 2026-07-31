// AppArmor denial parsing, profile mode management, and training-session hints.

export interface AppArmorProfile {
  name: string;
  mode: string;
}

export interface AppArmorDenial {
  profile: string | null;
  operation: string | null;
  name: string | null;
  raw: string;
}

export interface AppArmorTimeline {
  total: number;
  recent: AppArmorDenial[];
  topProfiles: Array<{ profile: string; count: number }>;
}

export function parseAaStatus(text: unknown) {
  const profiles: AppArmorProfile[] = [];
  const lines = String(text ?? '').split('\n');
  for (const line of lines) {
    const m = /^\s*(\S+)\s+\((\w+)\)/.exec(line.trim());
    if (!m) continue;
    profiles.push({ name: m[1], mode: m[2] });
  }
  const enforce = profiles.filter(p => p.mode === 'enforce').length;
  const complain = profiles.filter(p => p.mode === 'complain').length;
  return { profiles, enforce, complain, total: profiles.length };
}

export function parseAppArmorDenial(line: unknown): AppArmorDenial | null {
  const text = String(line ?? '');
  if (!/apparmor=|audit.*apparmor|type=1400|DENIED.*apparmor/i.test(text)) return null;
  const profile = /profile="([^"]+)"/.exec(text)?.[1]
    ?? /apparmor="([^"]+)"/.exec(text)?.[1]
    ?? null;
  const operation = /\boperation="([^"]+)"/.exec(text)?.[1] ?? null;
  const name = /\bname="([^"]+)"/.exec(text)?.[1] ?? null;
  return {
    profile,
    operation,
    name,
    raw: text.trim(),
  };
}

export function buildAppArmorDenialTimeline(lines: readonly unknown[] = []): AppArmorTimeline {
  const denials: AppArmorDenial[] = [];
  for (const line of lines) {
    const row = parseAppArmorDenial(line);
    if (row) denials.push(row);
  }
  const byProfile = new Map<string, number>();
  for (const d of denials) {
    const key = d.profile ?? 'unknown';
    byProfile.set(key, (byProfile.get(key) ?? 0) + 1);
  }
  return {
    total: denials.length,
    recent: denials.slice(-20),
    topProfiles: [...byProfile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([profile, count]) => ({ profile, count })),
  };
}

export function suggestProfileTraining(profileName: unknown) {
  const name = String(profileName ?? '').trim();
  if (!name) return null;
  return {
    profile: name,
    steps: [
      `aa-complain ${name}`,
      'Run the workload that triggers denials',
      `aa-logprof -f /var/log/audit/audit.log  # or journalctl for profile ${name}`,
      `aa-enforce ${name}`,
    ],
    confidence: 0.8,
    sideEffects: ['Profile in complain mode is permissive until re-enforced'],
  };
}

export interface AppArmorFix {
  id: string;
  type: 'profile-training' | 'info';
  title: string;
  confidence: number;
  priority: number;
  sideEffects: string[];
  profile?: string;
  steps?: string[];
}

export function rankAppArmorFixes({
  timeline,
  profiles = [],
}: { timeline?: Partial<AppArmorTimeline>; profiles?: readonly AppArmorProfile[] } = {}): AppArmorFix[] {
  const fixes: AppArmorFix[] = [];
  for (const { profile, count } of timeline?.topProfiles ?? []) {
    if (count >= 2) {
      const training = suggestProfileTraining(profile);
      if (!training) continue;
      fixes.push({
        id: `aa-train-${profile}`,
        type: 'profile-training',
        title: `Train profile ${profile}`,
        ...training,
        priority: 1,
      });
    }
  }
  const unconfined = profiles.filter(p => p.name === 'unconfined' || p.mode === 'unconfined');
  if (unconfined.length) {
    fixes.push({
      id: 'aa-unconfined',
      type: 'info',
      title: 'Some processes run unconfined',
      confidence: 0.6,
      priority: 3,
      sideEffects: [],
    });
  }
  return fixes.sort((a, b) => a.priority - b.priority || (b.confidence ?? 0) - (a.confidence ?? 0));
}
