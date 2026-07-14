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

function applySettingFix(key, value) {
  const entry = TUNABLE_SETTINGS.find(e => e.id === key);
  if (!entry) return Promise.resolve({ success: false, error: `Unknown setting: ${key}` });
  if (entry.validate && !entry.validate(value)) {
    return Promise.resolve({ success: false, error: `Invalid value for ${key}: ${JSON.stringify(value)}` });
  }
  return Promise.resolve(entry.apply(tuning, value, {}));
}

function applyProfileFix(profileKey) {
  const profile = PROFILES[profileKey];
  if (!profile) return Promise.resolve({ success: false, error: `Unknown profile: ${profileKey}` });
  return tuning.applyProfile(profile, profileKey);
}

function resolveFix(fix) {
  switch (fix.type) {
    case 'stopService': return tuning.stopService(fix.params.name);
    case 'startService': return tuning.startService(fix.params.name);
    case 'applySetting': return applySettingFix(fix.params.key, fix.params.value);
    case 'applyProfile': return applyProfileFix(fix.params.profileKey);
    default: return Promise.resolve({ success: false, error: `Unknown fix type: ${fix.type}` });
  }
}

export async function applyDiagnosisFix(findingId) {
  try {
    const findings = await diagnosis.getFindings();
    const finding = findings.find(f => f.id === findingId);
    if (!finding?.suggestedFix) return { success: false, error: 'No fix available for this finding' };
    const result = await resolveFix(finding.suggestedFix);
    return result ?? { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}
