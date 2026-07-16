export function asCgroupLimits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const cpuCores = value.cpuCores == null ? null : Number(value.cpuCores);
  const memoryMb = value.memoryMb == null ? null : Number(value.memoryMb);
  if (cpuCores != null && (!Number.isFinite(cpuCores) || cpuCores < 0.1 || cpuCores > 64)) return null;
  if (memoryMb != null && (!Number.isFinite(memoryMb) || memoryMb < 64 || memoryMb > 1_048_576)) return null;
  if (cpuCores == null && memoryMb == null) return null;
  return {
    cpuCores: cpuCores == null ? null : cpuCores,
    memoryMb: memoryMb == null ? null : memoryMb,
  };
}

export function asSnapshotId(value) {
  if (typeof value !== 'string' || !/^\d{10,}$/.test(value)) return null;
  return value;
}

