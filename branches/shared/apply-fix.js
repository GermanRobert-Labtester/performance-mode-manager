// Resolves a Diagnosis finding's suggestedFix descriptor into an actual
// Tuning call. Lives outside both diagnosis/ and tuning/ deliberately:
// Diagnosis produces read-only findings and must never call Tuning itself
// (see docs/superpowers/specs/2026-07-14-three-layer-architecture-design.md)
// — this is the coordinator the UI calls once the user has accepted a fix,
// the "UI -> user chooses fix -> Tuning" step in that flow.
import diagnosis from './diagnosis/diagnosis-service.js';
import tuning from './tuning/tuning-service.js';
import configSnapshots from './tuning/config-snapshot-service.js';
import cgroupLimits from './tuning/cgroup-limits-service.js';
import { TUNABLE_SETTINGS } from './tuning/tunable-settings.js';
import { PROFILES } from './tuning/core-profiles.js';
import { sanitizeErrorMessage } from './safe-path.js';
import { warn as logWarn } from './log.js';
import {
  asFindingId, asServiceName, asProfileKey, asBlockDevice, asIoScheduler, asMaskableService,
  asEnableTimer, asNetworkSysctlEntries, asEppValue, asPid, asCgroupLimits
} from './ipc-validate.js';
import { ActionPipeline } from './verification/action-pipeline.js';
import { mapFixTypeToActionType } from './verification/verification-contracts.js';
import actionLog from './audit/action-log-service.js';
import { applyKernelParam } from './tuning/kernel-cmdline-service.js';
import linuxWideTuning from './tuning/linux-wide-tuning-service.js';
import {
  asOomProtectionLevel, asRestoreconPath, asSelinuxBoolean, asMinFreeKbytes,
} from './ipc-validators/linuxWide.js';

const FIX_TYPES = new Set([
  'stopService', 'startService', 'applySetting', 'applyProfile',
  'applyZramVmTuning', 'applyIoScheduler', 'maskService', 'enableTimer', 'disableZswap',
  'applyContextGovernor', 'applyNetworkSysctl', 'setEpp', 'setCgroupLimits',
  'applyKernelParam',
  'applySwappiness', 'applyOomProtection', 'applyRestorecon', 'applySetsebool', 'applyMinFreeKbytes',
]);

function applySettingFix(key, value) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 64) {
    return Promise.resolve({ success: false, error: 'Invalid setting key' });
  }
  const entry = TUNABLE_SETTINGS.find(e => e.id === key);
  if (!entry) return Promise.resolve({ success: false, error: `Unknown setting: ${key}` });
  if (entry.validate && !entry.validate(value)) {
    return Promise.resolve({ success: false, error: `Invalid value for ${key}` });
  }
  return Promise.resolve(entry.apply(tuning, value, {}));
}

function applyProfileFix(profileKey) {
  const key = asProfileKey(profileKey);
  if (!key || key === 'custom') {
    return Promise.resolve({ success: false, error: 'Invalid profile key' });
  }
  const profile = PROFILES[key];
  if (!profile) return Promise.resolve({ success: false, error: `Unknown profile: ${key}` });
  return tuning.applyProfile(profile, key);
}

function resolveFix(fix, { authSession = null } = {}) {
  if (!fix || typeof fix !== 'object' || !FIX_TYPES.has(fix.type)) {
    return Promise.resolve({ success: false, error: `Unknown fix type: ${fix?.type}` });
  }
  const params = fix.params && typeof fix.params === 'object' ? fix.params : {};
  switch (fix.type) {
    case 'stopService': {
      const name = asServiceName(params.name);
      if (!name) return Promise.resolve({ success: false, error: 'Invalid service name' });
      return tuning.stopService(name);
    }
    case 'startService': {
      const name = asServiceName(params.name);
      if (!name) return Promise.resolve({ success: false, error: 'Invalid service name' });
      return tuning.startService(name);
    }
    case 'applySetting':
      return applySettingFix(params.key, params.value);
    case 'applyProfile':
      return applyProfileFix(params.profileKey);
    case 'applyZramVmTuning':
      return tuning.applyZramVmTuning();
    case 'applyIoScheduler': {
      const device = asBlockDevice(params.device);
      const scheduler = asIoScheduler(params.scheduler);
      if (!device || !scheduler) return Promise.resolve({ success: false, error: 'Invalid I/O scheduler request' });
      return tuning.setDeviceIoScheduler(device, scheduler);
    }
    case 'maskService': {
      const name = asMaskableService(params.name);
      if (!name) return Promise.resolve({ success: false, error: 'Invalid maskable service' });
      return tuning.maskBootService(name);
    }
    case 'enableTimer': {
      const name = asEnableTimer(params.name);
      if (!name) return Promise.resolve({ success: false, error: 'Invalid timer unit' });
      return tuning.enableSystemdTimer(name);
    }
    case 'disableZswap':
      return tuning.disableZswap();
    case 'applyContextGovernor':
      return tuning.applyContextGovernor();
    case 'applyNetworkSysctl': {
      const entries = asNetworkSysctlEntries(params.entries);
      if (!entries) return Promise.resolve({ success: false, error: 'Invalid network sysctl entries' });
      return tuning.applyNetworkSysctl(entries);
    }
    case 'setEpp': {
      const epp = asEppValue(params.value);
      if (!epp) return Promise.resolve({ success: false, error: 'Invalid EPP value' });
      return tuning.setEnergyPerformancePreference(epp);
    }
    case 'setCgroupLimits': {
      const pid = asPid(params.pid);
      const limits = asCgroupLimits(params);
      if (pid == null || !limits) {
        return Promise.resolve({ success: false, error: 'Invalid cgroup limit request' });
      }
      return cgroupLimits.applyProcessLimits(pid, limits);
    }
    case 'applyKernelParam': {
      const paramKey = typeof params.paramKey === 'string' ? params.paramKey : params.param;
      const value = params.value == null ? null : String(params.value);
      if (!paramKey || !authSession?.runPrivileged) {
        return Promise.resolve({ success: false, needsAuth: true, error: 'Kernel parameter changes require authentication' });
      }
      return applyKernelParam(paramKey, value, authSession);
    }
    case 'applySwappiness': {
      const sw = Number.parseInt(params.value, 10);
      if (!Number.isFinite(sw) || sw < 0 || sw > 200) {
        return Promise.resolve({ success: false, error: 'Invalid swappiness value' });
      }
      return tuning.setSwappiness(sw);
    }
    case 'applyOomProtection': {
      const name = asServiceName(params.service ?? params.name);
      const level = asOomProtectionLevel(params.level ?? 'soft');
      if (!name || !level) return Promise.resolve({ success: false, error: 'Invalid OOM protection request' });
      if (!authSession?.runPrivileged) {
        return Promise.resolve({ success: false, needsAuth: true, error: 'OOM protection requires authentication' });
      }
      return linuxWideTuning.applyOomScoreAdjust(name, level, authSession);
    }
    case 'applyRestorecon': {
      const path = asRestoreconPath(params.path);
      if (!path) return Promise.resolve({ success: false, error: 'Invalid restorecon path' });
      if (!authSession?.runPrivileged) {
        return Promise.resolve({ success: false, needsAuth: true, error: 'restorecon requires authentication' });
      }
      return linuxWideTuning.applyRestorecon(path, authSession);
    }
    case 'applySetsebool': {
      const booleanName = asSelinuxBoolean(params.boolean ?? params.name);
      if (!booleanName) return Promise.resolve({ success: false, error: 'Invalid SELinux boolean' });
      if (!authSession?.runPrivileged) {
        return Promise.resolve({ success: false, needsAuth: true, error: 'setsebool requires authentication' });
      }
      const on = params.value !== false && params.value !== 'off' && params.value !== 0;
      return linuxWideTuning.applySetsebool(booleanName, on, authSession);
    }
    case 'applyMinFreeKbytes': {
      const kb = asMinFreeKbytes(params.value);
      if (kb == null) return Promise.resolve({ success: false, error: 'Invalid min_free_kbytes' });
      if (!authSession?.runPrivileged) {
        return Promise.resolve({ success: false, needsAuth: true, error: 'sysctl change requires authentication' });
      }
      return linuxWideTuning.setMinFreeKbytes(kb, authSession);
    }
    default:
      return Promise.resolve({ success: false, error: `Unknown fix type: ${fix.type}` });
  }
}

function pipelineEnabled(opts = {}, fix) {
  if (opts.usePipeline === true) return true;
  if (opts.usePipeline === false) return false;
  if (opts.verify === true) return true;
  if (process.env.CODEX_VERIFY === '1') return true;
  if (fix && mapFixTypeToActionType(fix.type, fix.params ?? {}).spec) return true;
  return false;
}

/**
 * Apply a fix descriptor.
 * Set `usePipeline: true` or `CODEX_VERIFY=1` to run pre-snapshot → verify →
 * watchdog → action log. Default remains a plain apply so existing callers
 * and tests are unchanged.
 */
export async function applyFixDescriptor(fix, {
  snapshotLabel = 'pre-fix',
  userConfirmed = true,
  usePipeline,
  verify,
  authSession = null,
} = {}) {
  try {
    if (!fix || typeof fix !== 'object' || !FIX_TYPES.has(fix.type)) {
      return { success: false, error: `Unknown fix type: ${fix?.type}` };
    }

    if (pipelineEnabled({ usePipeline, verify }, fix)) {
      const pipeline = new ActionPipeline({
        executeFn: async f => {
          const r = await resolveFix(f, { authSession });
          if (r && typeof r === 'object') {
            return {
              ...r,
              // Require explicit success — missing flag is a contract failure, not OK.
              success: r.success === true,
              error: r.error ? sanitizeErrorMessage(r.error) : r.error,
            };
          }
          return { success: false, error: 'No result from fix executor' };
        },
      });
      const piped = await pipeline.run(fix, { userConfirmed, label: snapshotLabel });
      if (piped.executeResult && typeof piped.executeResult === 'object') {
        return {
          ...piped.executeResult,
          success: piped.success,
          verification: piped.verification,
          badge: piped.badge,
          rollback: piped.rollback,
          failure: piped.failure,
          logId: piped.logId,
          error: piped.executeResult.error
            ? sanitizeErrorMessage(piped.executeResult.error)
            : piped.executeResult.error,
        };
      }
      return piped;
    }

    let snapshotCaptured = true;
    try {
      await configSnapshots.captureState(snapshotLabel);
    } catch (snapErr) {
      snapshotCaptured = false;
      logWarn('Pre-action snapshot failed:', sanitizeErrorMessage(snapErr));
    }
    const result = await resolveFix(fix, { authSession });
    const explicitSuccess = result?.success === true;
    let auditLogged = true;
    try {
      await actionLog.append({
        actionType: `action.${fix.type}`,
        target: fix.params?.key ?? fix.params?.name ?? fix.params?.profileKey ?? fix.type,
        oldValue: null,
        newValue: fix.params ?? null,
        userConfirmed,
        autoApplied: !userConfirmed,
        outcome: explicitSuccess ? 'success' : 'failure',
        verificationBadge: 'unverified',
        metadata: { executeResult: result, label: snapshotLabel, snapshotCaptured },
      });
    } catch (logErr) {
      auditLogged = false;
      logWarn('Action log append failed:', sanitizeErrorMessage(logErr));
    }

    if (result && typeof result === 'object') {
      return {
        ...result,
        success: explicitSuccess,
        snapshotCaptured,
        auditLogged,
        error: result.error ? sanitizeErrorMessage(result.error) : result.error,
      };
    }
    return {
      success: false,
      error: 'No result from fix executor',
      snapshotCaptured,
      auditLogged,
    };
  } catch (e) {
    return { success: false, error: sanitizeErrorMessage(e) };
  }
}

export async function applyDiagnosisFix(findingId, opts = {}) {
  try {
    const id = asFindingId(findingId);
    if (!id) return { success: false, error: 'Invalid finding id' };
    const findings = await diagnosis.getFindings();
    if (!Array.isArray(findings)) return { success: false, error: 'Diagnostics unavailable' };
    const finding = findings.find(f => f && f.id === id);
    if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
    if (!FIX_TYPES.has(finding.suggestedFix.type)) {
      return { success: false, error: `Unknown fix type: ${finding.suggestedFix.type}` };
    }
    return applyFixDescriptor(finding.suggestedFix, {
      snapshotLabel: 'pre-diagnosis-fix',
      authSession: opts.authSession ?? null,
      ...opts,
    });
  } catch (e) {
    return { success: false, error: sanitizeErrorMessage(e) };
  }
}

export { resolveFix, FIX_TYPES, pipelineEnabled };
