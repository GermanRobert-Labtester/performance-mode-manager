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
export const TUNABLE_SETTINGS = [
  {
    id: 'energyPerformancePreference',
    apply: (controller, value) => controller.setEnergyPerformancePreference(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).epp,
    validate: (value) => typeof value === 'string'
      && /^(power|balance_power|balance_performance|performance|default)$/.test(value),
  },
  {
    id: 'cpuGovernor',
    apply: (controller, value) => controller.setCPUGovernor(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).governor,
    // The exact available set is checked against sysfs by setCPUGovernor().
    // This lexical guard keeps the value safe before it reaches that layer.
    validate: (value) => typeof value === 'string' && /^[a-z0-9_-]{1,32}$/i.test(value),
  },
  {
    id: 'turbo',
    apply: (controller, value) => controller.setTurboBoost(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).turbo,
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'swappiness',
    apply: (controller, value) => controller.setSwappiness(value),
    readCurrent: async (monitor) => monitor.readSwappiness(),
    // Linux accepts 0-200; zram setups commonly use 180.
    validate: (value) => Number.isSafeInteger(value) && value >= 0 && value <= 200,
  },
  {
    id: 'pageCluster',
    apply: (controller, value) => controller.setPageCluster(value),
    readCurrent: async (monitor) => monitor.readPageCluster(),
    validate: (value) => Number.isSafeInteger(value) && value >= 0 && value <= 3,
  },
  {
    id: 'applyZramVmTuning',
    apply: (controller, value) =>
      value ? controller.applyZramVmTuning() : Promise.resolve({ success: true, skipped: true }),
    validate: (value) => typeof value === 'boolean',
  },
  {
    id: 'cpuFreqMax',
    apply: (controller, value) => controller.setCpuFreqMax(value),
    validate: (value) => value === 'max'
      || (typeof value === 'string'
        && /^(?:[2-9]\d\d|[1-9]\d{3,4})MHz$/.test(value)
        && Number.parseInt(value, 10) >= 200
        && Number.parseInt(value, 10) <= 10000),
  },
  {
    id: 'vmDirtyRatio',
    apply: (controller, value, allSettings) =>
      controller.setVmDirtyRatios(value, allSettings?.vmDirtyBackgroundRatio ?? 5),
    validate: (value, allSettings) => {
      const background = allSettings?.vmDirtyBackgroundRatio ?? 5;
      return Number.isSafeInteger(value)
        && value >= 1 && value <= 100
        && Number.isSafeInteger(background)
        && background >= 0
        && background <= value
        && background <= 100;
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
