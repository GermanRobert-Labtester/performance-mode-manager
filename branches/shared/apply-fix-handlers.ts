// Fix-type handler map for resolveFix dispatch.
import tuning from './tuning/tuning-service.js';
import cgroupLimits from './tuning/cgroup-limits-service.js';
import {
  asServiceName, asBlockDevice, asIoScheduler, asMaskableService,
  asEnableTimer, asNetworkSysctlEntries, asEppValue, asPid, asCgroupLimits,
} from './ipc-validate.js';
import { applyKernelParam } from './tuning/kernel-cmdline-service.js';
import linuxWideTuning from './tuning/linux-wide-tuning-service.js';
import {
  asOomProtectionLevel, asRestoreconPath, asSelinuxBoolean, asMinFreeKbytes,
} from './ipc-validators/linuxWide.js';
import {
  type FixHandler,
  normalizeFixResult,
  applySettingFix,
  applyProfileFix,
  requireAuth,
} from './apply-fix-helpers.js';

/** Prototype methods attached via Object.assign — not visible on TuningService's class type. */
interface TuningFixOps {
  stopService(name: string): Promise<unknown>;
  startService(name: string): Promise<unknown>;
  applyZramVmTuning(): Promise<unknown>;
  setDeviceIoScheduler(device: string, scheduler: string): Promise<unknown>;
  maskBootService(name: string): Promise<unknown>;
  enableSystemdTimer(name: string): Promise<unknown>;
  disableZswap(): Promise<unknown>;
  applyContextGovernor(): Promise<unknown>;
  applyNetworkSysctl(entries: unknown): Promise<unknown>;
  setEnergyPerformancePreference(value: string): Promise<unknown>;
  setSwappiness(value: number): Promise<unknown>;
}

const tuningOps = tuning as unknown as TuningFixOps;

export const HANDLERS: Readonly<Record<string, FixHandler>> = {
  stopService: async (params) => {
    const name = asServiceName(params.name);
    if (!name) return { success: false, error: 'Invalid service name' };
    return normalizeFixResult(await tuningOps.stopService(name));
  },
  startService: async (params) => {
    const name = asServiceName(params.name);
    if (!name) return { success: false, error: 'Invalid service name' };
    return normalizeFixResult(await tuningOps.startService(name));
  },
  applySetting: (params) => applySettingFix(params.key, params.value),
  applyProfile: (params) => applyProfileFix(params.profileKey),
  applyZramVmTuning: async () => normalizeFixResult(await tuningOps.applyZramVmTuning()),
  applyIoScheduler: async (params) => {
    const device = asBlockDevice(params.device);
    const scheduler = asIoScheduler(params.scheduler);
    if (!device || !scheduler) return { success: false, error: 'Invalid I/O scheduler request' };
    return normalizeFixResult(await tuningOps.setDeviceIoScheduler(device, scheduler));
  },
  maskService: async (params) => {
    const name = asMaskableService(params.name);
    if (!name) return { success: false, error: 'Invalid maskable service' };
    return normalizeFixResult(await tuningOps.maskBootService(name));
  },
  enableTimer: async (params) => {
    const name = asEnableTimer(params.name);
    if (!name) return { success: false, error: 'Invalid timer unit' };
    return normalizeFixResult(await tuningOps.enableSystemdTimer(name));
  },
  disableZswap: async () => normalizeFixResult(await tuningOps.disableZswap()),
  applyContextGovernor: async () => normalizeFixResult(await tuningOps.applyContextGovernor()),
  applyNetworkSysctl: async (params) => {
    const entries = asNetworkSysctlEntries(params.entries);
    if (!entries) return { success: false, error: 'Invalid network sysctl entries' };
    return normalizeFixResult(await tuningOps.applyNetworkSysctl(entries));
  },
  setEpp: async (params) => {
    const epp = asEppValue(params.value);
    if (!epp) return { success: false, error: 'Invalid EPP value' };
    return normalizeFixResult(await tuningOps.setEnergyPerformancePreference(epp));
  },
  setCgroupLimits: async (params) => {
    const pid = asPid(params.pid);
    const limits = asCgroupLimits(params);
    if (pid == null || !limits) return { success: false, error: 'Invalid cgroup limit request' };
    return normalizeFixResult(await cgroupLimits.applyProcessLimits(pid, limits));
  },
  applyKernelParam: async (params, authSession) => {
    const paramKey = typeof params.paramKey === 'string' ? params.paramKey : params.param;
    const value = params.value == null ? null : String(params.value);
    const authErr = await requireAuth(authSession, 'Kernel parameter changes require authentication');
    if (authErr || !paramKey || typeof paramKey !== 'string') {
      return authErr ?? { success: false, needsAuth: true, error: 'Kernel parameter changes require authentication' };
    }
    return normalizeFixResult(await applyKernelParam(paramKey, value, authSession!));
  },
  applySwappiness: async (params) => {
    const sw = Number.parseInt(String(params.value), 10);
    if (!Number.isFinite(sw) || sw < 0 || sw > 200) {
      return { success: false, error: 'Invalid swappiness value' };
    }
    return normalizeFixResult(await tuningOps.setSwappiness(sw));
  },
  applyOomProtection: async (params, authSession) => {
    const name = asServiceName(params.service ?? params.name);
    const level = asOomProtectionLevel(params.level ?? 'soft');
    if (!name || !level) return { success: false, error: 'Invalid OOM protection request' };
    const authErr = await requireAuth(authSession, 'OOM protection requires authentication');
    if (authErr) return authErr;
    return normalizeFixResult(await linuxWideTuning.applyOomScoreAdjust(name, level, authSession!));
  },
  applyRestorecon: async (params, authSession) => {
    const path = asRestoreconPath(params.path);
    if (!path) return { success: false, error: 'Invalid restorecon path' };
    const authErr = await requireAuth(authSession, 'restorecon requires authentication');
    if (authErr) return authErr;
    return normalizeFixResult(await linuxWideTuning.applyRestorecon(path, authSession!));
  },
  applySetsebool: async (params, authSession) => {
    const booleanName = asSelinuxBoolean(params.boolean ?? params.name);
    if (!booleanName) return { success: false, error: 'Invalid SELinux boolean' };
    const authErr = await requireAuth(authSession, 'setsebool requires authentication');
    if (authErr) return authErr;
    const on = params.value !== false && params.value !== 'off' && params.value !== 0;
    return normalizeFixResult(await linuxWideTuning.applySetsebool(booleanName, on, authSession!));
  },
  applyMinFreeKbytes: async (params, authSession) => {
    const kb = asMinFreeKbytes(params.value);
    if (kb == null) return { success: false, error: 'Invalid min_free_kbytes' };
    const authErr = await requireAuth(authSession, 'sysctl change requires authentication');
    if (authErr) return authErr;
    return normalizeFixResult(await linuxWideTuning.setMinFreeKbytes(kb, authSession!));
  },
};
