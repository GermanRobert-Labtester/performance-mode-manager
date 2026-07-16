// Suspend/hibernate validator and sleep diagnostics.

export function validateSleepConfiguration({
  ramMb,
  swapMb,
  resumeUuid,
  swapHasResume,
  initramfsResume,
  sleepConf,
  hibernateMode,
} = {}) {
  const issues = [];
  const warnings = [];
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

export function parseSleepJournalTimeline(lines = []) {
  const events = [];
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

export function parseSleepConf(text) {
  const raw = String(text ?? '');
  const get = key => {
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

export function parseWakeupSources(sources = []) {
  return sources.map(s => ({
    path: s.path,
    name: s.name,
    enabled: s.enabled === 'enabled',
    count: Number.parseInt(s.count ?? '0', 10) || 0,
    togglePath: s.path ? `${s.path}/power/wakeup` : null,
  }));
}

export function parseLogindConf(text) {
  const raw = String(text ?? '');
  const get = key => new RegExp(`^#?\\s*${key}=(\\S+)`, 'm').exec(raw)?.[1] ?? null;
  return {
    HandleLidSwitch: get('HandleLidSwitch'),
    HandlePowerKey: get('HandlePowerKey'),
    HandleSuspendKey: get('HandleSuspendKey'),
    IdleAction: get('IdleAction'),
  };
}

export function parsePowerStates(stateText = '', acpiStates = []) {
  const available = String(stateText ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    available,
    supportsSuspend: available.includes('mem'),
    supportsHibernate: available.includes('disk'),
    supportsHybrid: available.includes('disk') && available.includes('mem'),
    acpiExposed: acpiStates,
  };
}

export function checkEncryptedSwapHibernate({ swapEncrypted = false, ephemeralKey = false } = {}) {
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

export function verifyResumeKernelParams({ cmdlineResumeUuid, activeSwapUuid, resumeOffset = null } = {}) {
  const match = cmdlineResumeUuid && activeSwapUuid && cmdlineResumeUuid === activeSwapUuid;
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