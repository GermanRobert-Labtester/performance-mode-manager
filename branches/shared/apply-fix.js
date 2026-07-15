// Resolves a Diagnosis finding's suggestedFix descriptor into an actual
// Tuning call. Lives outside both diagnosis/ and tuning/ deliberately:
// Diagnosis produces read-only findings and must never call Tuning itself
// (see docs/superpowers/specs/2026-07-14-three-layer-architecture-design.md)
// — this is the coordinator the UI calls once the user has accepted a fix,
// the "UI -> user chooses fix -> Tuning" step in that flow.
import diagnosis from './diagnosis/diagnosis-service.js';
import tuning from './tuning/tuning-service.js';
import { TUNABLE_SETTINGS } from './tuning/tunable-settings.js';
import { PROFILES } from './tuning/core-profiles.js';
import { sanitizeErrorMessage } from './safe-path.js';
import { asFindingId, asServiceName, asProfileKey } from './ipc-validate.js';

const FIX_TYPES = new Set(['stopService', 'startService', 'applySetting', 'applyProfile']);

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

function resolveFix(fix) {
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
    default:
      return Promise.resolve({ success: false, error: `Unknown fix type: ${fix.type}` });
  }
}

export async function applyDiagnosisFix(findingId) {
  try {
    const id = asFindingId(findingId);
    if (!id) return { success: false, error: 'Invalid finding id' };
    const findings = await diagnosis.getFindings();
    if (!Array.isArray(findings)) return { success: false, error: 'Diagnostics unavailable' };
    const finding = findings.find(f => f && f.id === id);
    if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
    const result = await resolveFix(finding.suggestedFix);
    if (result && typeof result === 'object') {
      return {
        ...result,
        error: result.error ? sanitizeErrorMessage(result.error) : result.error
      };
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: sanitizeErrorMessage(e) };
  }
}
