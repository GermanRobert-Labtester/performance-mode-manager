// Calculate affected settings without writing anything.

import { PROFILES } from '../tuning/core-profiles.js';
import { TUNABLE_SETTINGS } from '../tuning/tunable-settings.js';
import defaultMonitor from '../monitoring/monitor-service.js';
import defaultTuning from '../tuning/tuning-service.js';
import { classifyProfileRisk } from './risk-classification.js';
import { previewCommandsForFix } from './command-preview.js';
import type { TunableMonitor } from '../tuning/tunable-settings.js';
import type { OptimizationFix } from '../optimization-loop/contracts.js';

interface SimulationMonitor extends Partial<TunableMonitor> {}

interface SimulationTuning {
  getCurrentProfileKey?(): string | null;
}

function completeMonitor(monitor: SimulationMonitor): TunableMonitor {
  return {
    readCpuDetails: monitor.readCpuDetails ?? (async () => ({})),
    readSwappiness: monitor.readSwappiness ?? (async () => null),
    readPageCluster: monitor.readPageCluster ?? (async () => null),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseFix(value: unknown): OptimizationFix | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  return isRecord(value.params)
    ? { type: value.type, params: value.params }
    : { type: value.type };
}

async function readCurrentTunables(monitor: SimulationMonitor): Promise<Record<string, unknown>> {
  const current: Record<string, unknown> = {};
  const dependency = completeMonitor(monitor);
  for (const entry of TUNABLE_SETTINGS) {
    if (!entry?.readCurrent || typeof entry.id !== 'string') continue;
    try {
      current[entry.id] = await entry.readCurrent(dependency);
    } catch {
      current[entry.id] = null;
    }
  }
  return current;
}

/**
 * Simulate profile application — diffs only, no writes.
 */
export async function simulateProfile(profileKey: string, {
  monitor = defaultMonitor,
  tuning = defaultTuning,
}: { readonly monitor?: SimulationMonitor; readonly tuning?: SimulationTuning } = {}) {
  const profile = PROFILES[profileKey];
  if (!profile) return { success: false, error: `Unknown profile: ${profileKey}` };

  const currentKey = tuning.getCurrentProfileKey?.() ?? null;
  const currentTunables = await readCurrentTunables(monitor);
  const targetSettings = profile.settings ?? {};

  const settingChanges: Array<{ key: string; from: unknown; to: unknown }> = [];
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

  const fix: OptimizationFix = { type: 'applyProfile', params: { profileKey } };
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
export async function simulateFixes(
  fixes: unknown = [],
  { monitor = defaultMonitor }: { readonly monitor?: SimulationMonitor } = {},
) {
  if (!Array.isArray(fixes)) return { fixes: [], count: 0, error: 'Fixes must be an array' };
  const simulations: unknown[] = [];
  for (const value of fixes) {
    const fix = parseFix(value);
    if (!fix) {
      simulations.push({ success: false, error: 'Invalid fix descriptor' });
      continue;
    }
    if (fix?.type === 'applyProfile') {
      const profileKey = fix.params?.profileKey;
      simulations.push(typeof profileKey === 'string'
        ? await simulateProfile(profileKey, { monitor })
        : { success: false, error: 'Invalid profile key' });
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
