// SystemOps snapshot section builders (packages, systemd, desktop, boot, kernel).
import { isJsonObject } from '../shared/safe-json.js';
import { asSchedulerTunableKey, asSchedulerTunableValue } from '../shared/ipc-validators/kernel.js';
import { asCronEntryId } from '../shared/ipc-validators/systemOps.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  hardenableUnit,
  inspectableUnit,
  nested,
  nonNegativeInteger,
  rows,
  stringList,
} from './gui-systemd-parse.js';
import type { SystemOpsSnapshot } from './gui-systemd-parse.js';

export function parsePackagesSection(value: Record<string, unknown>): SystemOpsSnapshot['packages'] {
  const packageRoot = nested(value, 'prediction');
  return {
    packageCount: nonNegativeInteger(packageRoot.packageCount),
    estimatedBootDeltaSec: finiteNumberOrNull(packageRoot.estimatedBootDeltaSec),
    warnings: stringList(packageRoot.warnings, 40),
    kernelUpdates: rows(packageRoot.kernelUpdates, 20, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 300);
      const pending = textValue(candidate.pending, 300);
      return name && pending ? { name, pending } : null;
    }),
  };
}

export function parseSystemdSection(value: Record<string, unknown>): SystemOpsSnapshot['systemd'] {
  const systemd = isJsonObject(value) ? value : {};
  const security = nested(systemd, 'security');
  const timers = nested(systemd, 'timers');
  const timerOptimization = nested(timers, 'optimization');
  const mac = nested(systemd, 'mac');
  const macName = nested(mac, 'mac');
  return {
    security: {
      unsafeCount: nonNegativeInteger(security.unsafeCount),
      services: rows(security.services, 80, (candidate) => {
        if (!isJsonObject(candidate)) return null;
        const unit = textValue(candidate.unit, 128);
        const predicate = textValue(candidate.predicate, 300);
        if (!unit || !predicate) return null;
        return {
          unit,
          predicate,
          exposure: finiteNumberOrNull(candidate.exposure),
          canInspect: inspectableUnit(unit) !== null,
          canHarden: hardenableUnit(unit) !== null,
        };
      }),
    },
    timers: {
      count: Array.isArray(timers.timers) ? Math.min(timers.timers.length, 10_000) : 0,
      collisions: rows(timerOptimization.collisions, 100, (candidate) => {
        if (!isJsonObject(candidate)) return null;
        const slot = textValue(candidate.slot, 500);
        const units = stringList(candidate.units, 100);
        return slot && units.length ? { slot, units } : null;
      }),
    },
    mac: {
      name: textValue(macName.mac, 80) ?? 'none',
      hardeningNote: textValue(mac.hardeningNote) ?? '',
    },
  };
}

export function parseCronEntries(cron: Record<string, unknown>): SystemOpsSnapshot['cron'] {
  return rows(cron.entries, 100, (candidate) => {
    if (!isJsonObject(candidate)) return null;
    const rawId = textValue(candidate.id, 256);
    const schedule = textValue(candidate.schedule, 300);
    const command = textValue(candidate.command, 4_000);
    if (!rawId || !schedule || !command) return null;
    return { id: rawId, schedule, command, canMigrate: asCronEntryId(rawId) !== null };
  });
}

export function parseDesktopSection(desktop: Record<string, unknown>): SystemOpsSnapshot['desktop'] {
  const autostart = nested(desktop, 'autostart');
  const flatpak = nested(desktop, 'flatpak');
  const wayland = nested(desktop, 'wayland');
  return {
    autostartCount: nonNegativeInteger(autostart.enabledCount),
    flatpakCount: nonNegativeInteger(flatpak.count),
    wayland: {
      desktop: textValue(wayland.desktop, 200) ?? '',
      sessionType: textValue(wayland.sessionType, 200) ?? '',
      tunables: rows(wayland.tunables, 40, (candidate) => {
        if (!isJsonObject(candidate)) return null;
        const key = textValue(candidate.key, 300);
        const description = textValue(candidate.description, 1_000);
        return key && description ? { key, description } : null;
      }),
    },
  };
}

export function parseConfigSection(config: Record<string, unknown>): SystemOpsSnapshot['config'] {
  const sysctl = nested(config, 'sysctl');
  const initramfsConfig = nested(config, 'initramfs');
  return {
    repoDir: textValue(config.repoDir, 1_000) ?? '—',
    sysctlConflictCount: Array.isArray(sysctl.conflicts) ? Math.min(sysctl.conflicts.length, 10_000) : 0,
    initramfsBackend: textValue(initramfsConfig.backend, 120) ?? '—',
    suggestions: rows(initramfsConfig.suggestions, 40, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const key = textValue(candidate.key, 300);
      const reason = textValue(candidate.reason, 2_000);
      return key && reason ? { key, reason } : null;
    }),
  };
}

export function parseBootSection(boot: Record<string, unknown>): SystemOpsSnapshot['boot'] {
  const hardware = nested(boot, 'hardware');
  const hostonly = nested(boot, 'hostonly');
  const initrd = nested(boot, 'initrd');
  const microcode = nested(boot, 'microcode');
  const pareto = nested(boot, 'compressionPareto');
  const paretoRecommended = nested(pareto, 'recommended');
  return {
    hardware: {
      rootFs: textValue(hardware.rootFs, 120) ?? '—',
      hasNvme: hardware.hasNvme === true,
      isLaptop: hardware.isLaptop === true,
    },
    omitModuleCount: Array.isArray(boot.omitModules) ? Math.min(boot.omitModules.length, 10_000) : 0,
    estimatedSavingsSec: finiteNumberOrNull(boot.estimatedInitrdSavingsSec),
    hostonly: {
      recommendation: textValue(hostonly.recommendation, 500) ?? '',
      reason: textValue(hostonly.reason) ?? '',
      fallbackNote: textValue(hostonly.fallbackNote) ?? '',
    },
    initrd: { sizeMb: finiteNumberOrNull(initrd.sizeMb), path: textValue(initrd.initrdPath, 1_000) ?? '—' },
    microcode: {
      ok: microcode.ok === true,
      loadedRevision: textValue(microcode.loadedRevision, 120) ?? '—',
      issues: stringList(microcode.issues, 40),
    },
    pareto: {
      recommendedLabel: textValue(paretoRecommended.label, 200) ?? '—',
      note: textValue(pareto.note) ?? '',
      points: rows(pareto.points, 20, (candidate) => {
        if (!isJsonObject(candidate)) return null;
        const label = textValue(candidate.label, 200);
        return label ? { label, sizeMb: finiteNumberOrNull(candidate.sizeMb), decompressSec: finiteNumberOrNull(candidate.decompressSec) } : null;
      }),
    },
    optimizedConf: textValue(boot.optimizedConf, 16_384) ?? '',
  };
}

export function parseKernelTuningSection(kernelTuning: Record<string, unknown>): SystemOpsSnapshot['kernelTuning'] {
  const kernelConfig = nested(kernelTuning, 'config');
  const preemption = nested(kernelConfig, 'preemption');
  const recommended = nested(kernelConfig, 'recommended');
  const preemptDiff = nested(kernelConfig, 'preemptDiff');
  const audioDiff = nested(kernelConfig, 'audioDiff');
  const kconfigTune = nested(kernelTuning, 'kconfigTune');
  const tunePlan = nested(kconfigTune, 'plan');
  const nextTune = nested(tunePlan, 'next');
  return {
    preemption: textValue(preemption.label, 300) ?? 'unknown',
    recommended: textValue(recommended.label, 300) ?? '',
    preemptNote: textValue(preemptDiff.note) ?? '',
    audioTarget: textValue(audioDiff.target, 120) ?? 'rt',
    schedulers: rows(kernelTuning.schedulers, 40, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const key = asSchedulerTunableKey(candidate.key);
      const defaultValue = asSchedulerTunableValue(candidate.default);
      if (!key) return null;
      const current = typeof candidate.current === 'number' && Number.isFinite(candidate.current)
        ? String(candidate.current)
        : textValue(candidate.current, 120) ?? '—';
      return { key, current, defaultValue, note: textValue(candidate.note) ?? '' };
    }),
    nextKey: textValue(nextTune.key, 300) ?? '—',
    note: textValue(kconfigTune.note) ?? '',
  };
}
