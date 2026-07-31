// Re-export sysfs ops for TuningService thin wrappers.
export type { TuningSysfsHost, PrivilegedResult } from './tuning-sysfs-types.js';
export * from './tuning-sysfs-cpu.js';
export * from './tuning-sysfs-io.js';
