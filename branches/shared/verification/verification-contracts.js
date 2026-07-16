// VerificationSpec definitions per action type.

export const POSTCONDITION_KINDS = Object.freeze([
  'sysctl_equals', 'file_contains', 'service_active',
  'no_kernel_error', 'metric_within', 'benchmark_delta',
]);

/** @typedef {object} Postcondition */
/** @typedef {object} VerificationSpec */

export const VERIFICATION_CONTRACTS = Object.freeze({
  'action.app_optimisation': {
    actionId: 'action.app_optimisation', verifyAfterMs: 200, rollbackOnFail: false, watchdogSec: 30, deferred: false,
    surface: ['process_affinity', 'oom_score_adj'], postconditions: [],
  },
  'action.block_readahead': {
    actionId: 'action.block_readahead', verifyAfterMs: 200, rollbackOnFail: false, watchdogSec: 30, deferred: false,
    surface: ['read_ahead_kb'], postconditions: [],
  },
  'action.set_swappiness': {
    actionId: 'action.set_swappiness',
    verifyAfterMs: 200,
    rollbackOnFail: true,
    watchdogSec: 30,
    deferred: false,
    surface: ['vm.swappiness'],
    postconditions: [
      { kind: 'sysctl_equals', key: 'vm.swappiness', expected: null, hard: true },
      { kind: 'no_kernel_error', pattern: 'swappiness', windowMs: 500, hard: true },
    ],
  },
  'action.apply_profile': {
    actionId: 'action.apply_profile',
    verifyAfterMs: 500,
    rollbackOnFail: true,
    watchdogSec: 30,
    deferred: false,
    surface: ['profileKey'],
    postconditions: [
      { kind: 'metric_within', metric: 'psi.memory.avg10', max: 50, waitSec: 5, hard: false },
    ],
  },
  'action.mask_service': {
    actionId: 'action.mask_service',
    verifyAfterMs: 1000,
    rollbackOnFail: true,
    watchdogSec: 30,
    deferred: false,
    surface: ['service'],
    postconditions: [
      { kind: 'service_active', unit: null, expected: 'inactive', hard: true },
    ],
  },
  'action.grub_change': {
    actionId: 'action.grub_change',
    verifyAfterMs: 0,
    rollbackOnFail: true,
    watchdogSec: 120,
    deferred: true,
    surface: ['grub_cmdline'],
    postconditions: [
      { kind: 'benchmark_delta', metric: 'boot_time_ms', maxRegressionPct: 20, hard: true },
      { kind: 'file_contains', path: '/etc/default/grub', expected: null, hard: true },
    ],
  },
  'action.set_epp': {
    actionId: 'action.set_epp',
    verifyAfterMs: 300,
    rollbackOnFail: true,
    watchdogSec: 30,
    deferred: false,
    surface: ['epp'],
    postconditions: [
      { kind: 'metric_within', metric: 'cpu.temp', max: 95, waitSec: 5, hard: false },
    ],
  },
});

export function getVerificationSpec(actionType, params = {}) {
  const base = VERIFICATION_CONTRACTS[actionType];
  if (!base) return null;
  const spec = JSON.parse(JSON.stringify(base));
  for (const cond of spec.postconditions) {
    if (cond.expected === null && params.expected != null) cond.expected = String(params.expected);
    if (params.key && (cond.key == null || cond.key === 'vm.swappiness')) {
      cond.key = params.key.includes('.') ? params.key : `vm.${params.key}`;
    }
    if (cond.unit === null && params.unit) cond.unit = params.unit;
    if (cond.path && params.path) cond.path = params.path;
    if (cond.expected === null && params.contains) cond.expected = params.contains;
  }
  return spec;
}

export function mapFixTypeToActionType(fixType, params = {}) {
  const map = {
    applySetting: 'action.set_swappiness',
    applyProfile: 'action.apply_profile',
    maskService: 'action.mask_service',
    setEpp: 'action.set_epp',
    applyZramVmTuning: 'action.set_swappiness',
  };
  const actionType = map[fixType] ?? `action.${fixType}`;
  if (fixType === 'applySetting' && params.key) {
    return { actionType: `action.sysctl.${params.key}`, spec: getVerificationSpec('action.set_swappiness', { key: params.key, expected: params.value }) };
  }
  return { actionType, spec: getVerificationSpec(actionType, params) };
}

export default VERIFICATION_CONTRACTS;
