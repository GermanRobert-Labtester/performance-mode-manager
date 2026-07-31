// Suspend/hibernate validator and sleep diagnostics.

export interface SleepConfigValues {
  AllowSuspend: string | null;
  AllowHibernation: string | null;
  HibernateMode: string | null;
  SuspendState: string | null;
  HibernateDelaySec: string | null;
}

export interface SleepValidationInput {
  ramMb?: number | null;
  swapMb?: number | null;
  resumeUuid?: string | null;
  swapHasResume?: boolean;
  initramfsResume?: boolean;
  sleepConf?: Partial<SleepConfigValues> | null;
  hibernateMode?: string | null;
}

export function validateSleepConfiguration({
  ramMb,
  swapMb,
  resumeUuid,
  swapHasResume,
  initramfsResume,
  sleepConf,
  hibernateMode,
}: SleepValidationInput = {}) {
  const issues: string[] = [];
  const warnings: string[] = [];
  if ((swapMb ?? 0) < (ramMb ?? 0) && hibernateMode !== 'none') {
    issues.push('Swap smaller than RAM — hibernate may fail or be incomplete');
  }
  if (hibernateMode !== 'none' && !resumeUuid && !swapHasResume) {
    issues.push('No resume= kernel parameter or resume offset in swap');
  }
  if (hibernateMode !== 'none' && !initramfsResume) {
    warnings.push('Initramfs may lack resume support — regenerate after config change');
  }
  if (sleepConf?.AllowSuspend === 'no') warnings.push('Suspend disabled in systemd sleep.conf');
  if (sleepConf?.AllowHibernation === 'no' && hibernateMode !== 'none') {
    issues.push('Hibernation enabled in logind but blocked in sleep.conf');
  }
  return {
    hibernateViable: issues.length === 0,
    issues,
    warnings,
    level: issues.length ? 'critical' : warnings.length ? 'warning' : 'ok',
  };
}

export type SleepPhase = 'suspend-start' | 'resume' | 'hibernate' | 'blocked' | 'resume-disk';

export interface SleepTimelineEvent {
  phase: SleepPhase;
  line: string;
}

export function parseSleepJournalTimeline(lines: readonly unknown[] = []): SleepTimelineEvent[] {
  const events: SleepTimelineEvent[] = [];
  for (const line of lines) {
    const text = String(line);
    if (/Suspending|PM: suspend entry|Freezing user space processes/i.test(text)) {
      events.push({ phase: 'suspend-start', line: text.trim() });
    }
    if (/suspend exit|Resuming|PM: resume/i.test(text)) {
      events.push({ phase: 'resume', line: text.trim() });
    }
    if (/hibernation|swsusp|PM: hibernation/i.test(text)) {
      events.push({ phase: 'hibernate', line: text.trim() });
    }
    if (/blocked.*suspend|Failed to freeze/i.test(text)) {
      events.push({ phase: 'blocked', line: text.trim() });
    }
    if (/Resume from disk|resume from hibernation/i.test(text)) {
      events.push({ phase: 'resume-disk', line: text.trim() });
    }
  }
  return events;
}

export function parseSleepConf(text: unknown): SleepConfigValues {
  const raw = String(text ?? '');
  const get = (key: keyof SleepConfigValues): string | null => {
    const m = new RegExp(`^${key}=(\\S+)`, 'm').exec(raw);
    return m?.[1] ?? null;
  };
  return {
    AllowSuspend: get('AllowSuspend'),
    AllowHibernation: get('AllowHibernation'),
    HibernateMode: get('HibernateMode'),
    SuspendState: get('SuspendState'),
    HibernateDelaySec: get('HibernateDelaySec'),
  };
}

export interface WakeupSourceInput {
  path?: unknown;
  name?: unknown;
  enabled?: unknown;
  count?: unknown;
}

export function parseWakeupSources(sources: readonly WakeupSourceInput[] = []) {
  return sources.map(s => {
    const sourcePath = typeof s.path === 'string' && s.path.startsWith('/') ? s.path : null;
    return {
      path: sourcePath,
      name: typeof s.name === 'string' ? s.name : 'unknown',
      enabled: s.enabled === 'enabled',
      count: Number.parseInt(typeof s.count === 'string' ? s.count : '0', 10) || 0,
      togglePath: sourcePath ? `${sourcePath}/power/wakeup` : null,
    };
  });
}

export function parseLogindConf(text: unknown) {
  const raw = String(text ?? '');
  const get = (key: string): string | null => new RegExp(`^#?\\s*${key}=(\\S+)`, 'm').exec(raw)?.[1] ?? null;
  return {
    HandleLidSwitch: get('HandleLidSwitch'),
    HandlePowerKey: get('HandlePowerKey'),
    HandleSuspendKey: get('HandleSuspendKey'),
    IdleAction: get('IdleAction'),
  };
}

export function parsePowerStates(stateText: unknown = '', acpiStates: readonly string[] = []) {
  const available = String(stateText ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    available,
    supportsSuspend: available.includes('mem'),
    supportsHibernate: available.includes('disk'),
    supportsHybrid: available.includes('disk') && available.includes('mem'),
    acpiExposed: acpiStates,
  };
}

export function checkEncryptedSwapHibernate({
  swapEncrypted = false,
  ephemeralKey = false,
}: { swapEncrypted?: boolean; ephemeralKey?: boolean } = {}) {
  const safe = !swapEncrypted || !ephemeralKey;
  return {
    safe,
    swapEncrypted,
    ephemeralKey,
    level: safe ? 'ok' : 'critical',
    message: safe
      ? 'Encrypted swap configuration compatible with hibernate.'
      : 'Ephemeral encrypted swap key — hibernate image will not survive reboot.',
  };
}

export function verifyResumeKernelParams({
  cmdlineResumeUuid = null,
  activeSwapUuid = null,
  resumeOffset = null,
}: {
  cmdlineResumeUuid?: string | null;
  activeSwapUuid?: string | null;
  resumeOffset?: number | null;
} = {}) {
  const match = Boolean(cmdlineResumeUuid && activeSwapUuid && cmdlineResumeUuid === activeSwapUuid);
  return {
    match,
    cmdlineResumeUuid,
    activeSwapUuid,
    resumeOffset,
    level: match ? 'ok' : 'warning',
    message: match
      ? 'resume= UUID matches active swap.'
      : 'resume= kernel parameter may be stale after swap or kernel update.',
  };
}
