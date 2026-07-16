// Calculate affected settings without writing anything.

import { PROFILES } from '../tuning/core-profiles.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from '../tuning/tuning-service.js';
import { classifyProfileRisk } from './risk-classification.js';
import { previewCommandsForFix } from './command-preview.js';

async function readCurrentTunables(monitor) {
  const current = {};
  for (const entry of TUNABLE_SETTINGS) {
    if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
    try {
      current[entry.id] = await entry.readCurrent(monitor);
    } catch {
      current[entry.id] = null;
    }
  }
  return current;
}

/**
 * Simulate profile application — diffs only, no writes.
 */
export async function simulateProfile(profileKey, {
  monitor = defaultMonitor,
  tuning = defaultTuning,
} = {}) {
  const profile = PROFILES[profileKey];
  if (!profile) return { success: false, error: `Unknown profile: ${profileKey}` };

  const currentKey = tuning.getCurrentProfileKey?.() ?? null;
  const currentTunables = await readCurrentTunables(monitor);
  const targetSettings = profile.settings ?? {};

  const settingChanges = [];
  for (const [key, target] of Object.entries(targetSettings)) {
    const current = currentTunables[key];
    if (current !== target) {
      settingChanges.push({ key, from: current, to: target });
    }
  }

  const serviceChanges = (profile.services ?? []).map(name => ({
    action: 'stop_or_mask',
    name,
  }));
  const processChanges = (profile.processes ?? []).map(name => ({
    action: 'terminate_pattern',
    name,
  }));

  const fix = { type: 'applyProfile', params: { profileKey } };
  const commands = previewCommandsForFix(fix);
  const risk = classifyProfileRisk(profile, profileKey);

  return {
    success: true,
    profileKey,
    currentProfileKey: currentKey,
    risk,
    settingChanges,
    serviceChanges,
    processChanges,
    commands,
    summary: `${settingChanges.length} setting(s), ${serviceChanges.length} service(s), ${processChanges.length} process pattern(s)`,
    wouldReboot: false,
  };
}

/**
 * Simulate an arbitrary list of fix descriptors.
 */
export async function simulateFixes(fixes = [], { monitor = defaultMonitor } = {}) {
  const simulations = [];
  for (const fix of fixes) {
    if (fix?.type === 'applyProfile') {
      simulations.push(await simulateProfile(fix.params?.profileKey, { monitor }));
      continue;
    }
    simulations.push({
      success: true,
      fix,
      commands: previewCommandsForFix(fix),
      summary: fix.type,
    });
  }
  return { fixes: simulations, count: simulations.length };
}

export default { simulateProfile, simulateFixes };