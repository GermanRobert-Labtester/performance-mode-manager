// Hardware-aware profile builder — filter unsupported or harmful tweaks.

import type { HardwareProfile, OptimizationFix, Recommendation } from './contracts.js';

type CpuVendor = 'amd' | 'intel' | 'arm' | 'unknown';
type Capability = 'setRyzenadj' | 'intelGpuPanel' | 'amdGpuDpm';

const UNSUPPORTED: Readonly<Record<CpuVendor, Readonly<Partial<Record<Capability, boolean>>>>> = Object.freeze({
  amd: { setRyzenadj: false, intelGpuPanel: true },
  intel: { setRyzenadj: true, amdGpuDpm: true },
  arm: { setRyzenadj: true, amdGpuDpm: true, intelGpuPanel: true },
  unknown: { setRyzenadj: true, amdGpuDpm: true, intelGpuPanel: true },
});

const LAPTOP_WARNINGS = Object.freeze([
  'Avoid disabling thermald on laptops without an alternative thermal policy.',
  'Extreme performance profiles may shorten battery runtime on AC-unplugged sessions.',
]);

export function assessHardwareCompatibility(
  fix: OptimizationFix | null | undefined,
  hardware: HardwareProfile = {},
) {
  const cpu: CpuVendor = hardware.cpuVendor === 'amd' || hardware.cpuVendor === 'intel' || hardware.cpuVendor === 'arm'
    ? hardware.cpuVendor
    : 'unknown';
  const gpu = hardware.gpuVendor ?? null;
  const isLaptop = Boolean(hardware.isLaptop);
  const blocked = [];
  const warnings = [];

  if (fix?.type === 'setEpp' && cpu === 'arm') {
    blocked.push('EPP is not exposed on this CPU platform.');
  }
  if (fix?.params?.profileKey === 'extreme-performance' && isLaptop && hardware.onBattery) {
    warnings.push(LAPTOP_WARNINGS[1]);
  }
  if (fix?.type === 'applySetting' && fix.params?.key === 'vm.swappiness' && (hardware.ramGb ?? 0) >= 32) {
    warnings.push('High RAM system — swappiness changes may have limited benefit.');
  }
  if (gpu === 'nvidia' && fix?.type === 'applySetting' && String(fix.params?.key).includes('amdgpu')) {
    blocked.push('AMD GPU sysfs tweak does not apply to NVIDIA hardware.');
  }

  const vendorCaps = UNSUPPORTED[cpu] ?? UNSUPPORTED.unknown;
  if (isLaptop) warnings.push(...LAPTOP_WARNINGS.slice(0, 1));

  return {
    compatible: blocked.length === 0,
    blocked,
    warnings,
    capabilities: vendorCaps,
    hardware,
  };
}

export function filterRecommendations<T extends Recommendation>(
  recommendations: readonly T[] = [],
  hardware: HardwareProfile = {},
) {
  return recommendations
    .map(rec => {
      const fix = rec.fix ?? rec.suggestedFix ?? {
        type: rec.type ?? 'unknown',
        ...(rec.params === undefined ? {} : { params: rec.params }),
      };
      const check = assessHardwareCompatibility(fix, hardware);
      return { ...rec, hardware: check, eligible: check.compatible };
    })
    .filter(rec => rec.eligible);
}
