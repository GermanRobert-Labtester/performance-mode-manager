// Shared by any rule whose suggested fix is "re-apply one TUNABLE_SETTINGS
// entry to the value the current profile declares" (profile-drift and
// swap-pressure both do this).
import tuning from '../../tuning/tuning-service.js';
import { TUNABLE_SETTINGS } from '../../tuning/tunable-settings.js';

export function reapplySetting(key, value) {
  const entry = TUNABLE_SETTINGS.find(e => e.id === key);
  if (!entry) return Promise.resolve({ success: false, error: `Unknown setting: ${key}` });
  return Promise.resolve(entry.apply(tuning, value, {}));
}
