import { asPid } from './profile.js';
import { asCgroupLimits } from './governance.js';
import { isJsonObject } from '../safe-json.js';
import {
  asBlockDevice,
  asEnableTimer,
  asEppValue,
  asIntelligenceViewFix,
  asIoScheduler,
  asMaskableService,
  asNetworkSysctlEntries,
  ENABLE_TIMER_UNITS,
  EPP_VALUES,
  INTELLIGENCE_VIEW_FIX_TYPES,
  IO_SCHEDULERS,
  MASKABLE_BOOT_SERVICES,
  NETWORK_SYSCTL_KEYS,
  type IntelligenceFix,
  type NetworkSysctlEntry,
} from '../ipc-contracts/intelligence-fix.js';

export {
  asBlockDevice,
  asEnableTimer,
  asEppValue,
  asIoScheduler,
  asMaskableService,
  asNetworkSysctlEntries,
  ENABLE_TIMER_UNITS,
  EPP_VALUES,
  IO_SCHEDULERS,
  MASKABLE_BOOT_SERVICES,
  NETWORK_SYSCTL_KEYS,
};
export type { IntelligenceFix, NetworkSysctlEntry };

export const INTELLIGENCE_FIX_TYPES = new Set([
  ...INTELLIGENCE_VIEW_FIX_TYPES,
  'setCgroupLimits',
]);

export function asIntelligenceFix(value: unknown): IntelligenceFix | null {
  const viewFix = asIntelligenceViewFix(value);
  if (viewFix) return viewFix;
  if (!isJsonObject(value) || value.type !== 'setCgroupLimits') return null;
  const params = isJsonObject(value.params) ? value.params : {};
  const pid = asPid(params.pid);
  const limits = asCgroupLimits(params);
  if (pid == null || !limits) return null;
  return { type: value.type, params: { pid, ...limits } };
}
