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
    id: 'cpuGovernor',
    apply: (controller, value) => controller.setCPUGovernor(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).governor,
  },
  {
    id: 'turbo',
    apply: (controller, value) => controller.setTurboBoost(value),
    readCurrent: async (monitor) => (await monitor.readCpuDetails()).turbo,
  },
  {
    id: 'swappiness',
    apply: (controller, value) => controller.setSwappiness(value),
    readCurrent: async (monitor) => monitor.readSwappiness(),
  },
  {
    id: 'cpuFreqMax',
    apply: (controller, value) => controller.setCpuFreqMax(value),
  },
  {
    id: 'vmDirtyRatio',
    apply: (controller, value, allSettings) =>
      controller.setVmDirtyRatios(value, allSettings?.vmDirtyBackgroundRatio ?? 5),
  },
  {
    id: 'disableCStates',
    apply: (controller, value) =>
      value ? controller.disableCStates() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'disableEnergyState',
    apply: (controller, value) =>
      value ? controller.disableEnergyPerformancePreference() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'disableNicPowerSave',
    apply: (controller, value) =>
      value ? controller.disableNicPowerSave() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'setIoSchedulerPerformance',
    apply: (controller, value) =>
      value ? controller.setIoSchedulerPerformance() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'clearSystemCaches',
    apply: (controller, value) =>
      value ? controller.clearSystemCaches() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'clearUserCaches',
    apply: (controller, value) =>
      value ? controller.clearUserCaches() : Promise.resolve({ success: true, skipped: true }),
  },
  {
    id: 'killBackgroundProcesses',
    apply: (controller, value) =>
      value ? controller.killHighResourceBackgroundProcesses() : Promise.resolve({ success: true, skipped: true }),
  },
];
