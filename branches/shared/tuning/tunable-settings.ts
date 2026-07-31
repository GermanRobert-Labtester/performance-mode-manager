// The registry that replaces the old 15-branch if-chain inside applyProfile.
// Each entry names one tunable system setting: how to apply a value, and
// (optionally) how to read its current value back. readCurrent is what lets
// the Diagnosis layer's profile-drift rule notice when something has changed
// a setting behind the app's back — it's omitted for one-shot actions
// (cache clearing, killing background processes) that have no meaningful
// "current value" to compare against.
//
// apply(controller, value, allSettings) receives the whole settings object as
// a third argument only because vmDirtyRatio needs its paired
// vmDirtyBackgroundRatio value; every other entry ignores it.
export interface TunableController {
  setEnergyPerformancePreference(value: string): unknown;
  setCPUGovernor(value: string): unknown;
  setTurboBoost(value: boolean): unknown;
  setSwappiness(value: number): unknown;
  setPageCluster(value: number): unknown;
  applyZramVmTuning(): unknown;
  setCpuFreqMax(value: string): unknown;
  setVmDirtyRatios(ratio: number, background: number): unknown;
  disableCStates(): unknown;
  disableEnergyPerformancePreference(): unknown;
  disableNicPowerSave(): unknown;
  setIoSchedulerPerformance(): unknown;
  clearSystemCaches(): unknown;
  clearUserCaches(): unknown;
  killHighResourceBackgroundProcesses(): unknown;
}

export interface TunableMonitor {
  readCpuDetails(): Promise<{ readonly epp?: string | null; readonly governor?: string | null; readonly turbo?: boolean | null }>;
  readSwappiness(): Promise<unknown>;
  readPageCluster(): Promise<unknown>;
}

export interface TunableSetting {
  readonly id: string;
  readonly apply: (
    controller: TunableController,
    value: unknown,
    allSettings?: Readonly<Record<string, unknown>>,
  ) => unknown;
  readonly readCurrent?: (monitor: TunableMonitor) => Promise<unknown>;
  readonly validate: (value: unknown, allSettings?: Readonly<Record<string, unknown>>) => boolean;
}

const invalidValue = () => Promise.resolve({ success: false, error: 'Invalid tunable value' });

export const TUNABLE_SETTINGS: readonly TunableSetting[] = [
  {
    id: 'energyPerformancePreference',
    apply: (controller, value) => typeof value === 'string'
      ? controller.setEnergyPerformancePreference(value)
      : invalidValue(),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).epp,
    validate: (value) => typeof value === 'string'
      && /^(power|balance_power|balance_performance|performance|default)$/.test(value),
  },
  {
    id: 'cpuGovernor',
    apply: (controller, value) => typeof value === 'string' ? controller.setCPUGovernor(value) : invalidValue(),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).governor,
    // The exact available set is checked against sysfs by setCPUGovernor().
    // This lexical guard keeps the value safe before it reaches that layer.
    validate: (value) => typeof value === 'string' && /^[a-z0-9_-]{1,32}$/i.test(value),
  },
  {
    id: 'turbo',
    apply: (controller, value) => typeof value === 'boolean' ? controller.setTurboBoost(value) : invalidValue(),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).turbo,
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'swappiness',
    apply: (controller, value) => typeof value === 'number' ? controller.setSwappiness(value) : invalidValue(),
    readCurrent: async (monitor) => monitor.readSwappiness(),
    // Linux accepts 0-200; zram setups commonly use 180.
    validate: (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 200,
  },
  {
    id: 'pageCluster',
    apply: (controller, value) => typeof value === 'number' ? controller.setPageCluster(value) : invalidValue(),
    readCurrent: async (monitor) => monitor.readPageCluster(),
    validate: (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 3,
  },
  {
    id: 'applyZramVmTuning',
    apply: (controller, value) =>
      value ? controller.applyZramVmTuning() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'cpuFreqMax',
    apply: (controller, value) => typeof value === 'string' ? controller.setCpuFreqMax(value) : invalidValue(),
    validate: (value) => {
      if (value === 'max') return true;
      if (typeof value !== 'string' || !/^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(value)) return false;
      const mhz = Number.parseInt(value, 10);
      return mhz >= 200 && mhz <= 10000;
    },
  },
  {
    id: 'vmDirtyRatio',
    apply: (controller, value, allSettings) => {
      const background = allSettings?.vmDirtyBackgroundRatio ?? 5;
      return typeof value === 'number' && typeof background === 'number'
        ? controller.setVmDirtyRatios(value, background)
        : invalidValue();
    },
    validate: (value, allSettings) => {
      const background = allSettings?.vmDirtyBackgroundRatio ?? 5;
      if (typeof value !== 'number' || typeof background !== 'number') return false;
      const valueOk = Number.isSafeInteger(value) && value >= 1 && value <= 100;
      const bgOk = Number.isSafeInteger(background) && background >= 0 && background <= value && background <= 100;
      return valueOk && bgOk;
    },
  },
  {
    id: 'disableCStates',
    apply: (controller, value) =>
      value ? controller.disableCStates() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'disableEnergyState',
    apply: (controller, value) =>
      value ? controller.disableEnergyPerformancePreference() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'disableNicPowerSave',
    apply: (controller, value) =>
      value ? controller.disableNicPowerSave() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'setIoSchedulerPerformance',
    apply: (controller, value) =>
      value ? controller.setIoSchedulerPerformance() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'clearSystemCaches',
    apply: (controller, value) =>
      value ? controller.clearSystemCaches() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'clearUserCaches',
    apply: (controller, value) =>
      value ? controller.clearUserCaches() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'killBackgroundProcesses',
    apply: (controller, value) =>
      value ? controller.killHighResourceBackgroundProcesses() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
];
