// VerificationSpec definitions per action type.

import { isJsonObject } from '../safe-json.js';

export const POSTCONDITION_KINDS = Object.freeze([
  'sysctl_equals',
  'file_contains',
  'service_active',
  'no_kernel_error',
  'metric_within',
  'benchmark_delta',
] as const);

export type PostconditionKind = (typeof POSTCONDITION_KINDS)[number];

export interface Postcondition {
  kind: PostconditionKind;
  hard: boolean;
  key?: string | null;
  expected?: string | null;
  unit?: string | null;
  path?: string;
  pattern?: string;
  windowMs?: number;
  metric?: string;
  max?: number;
  waitSec?: number;
  maxRegressionPct?: number;
}

export interface VerificationSpec {
  actionId: string;
  verifyAfterMs: number;
  rollbackOnFail: boolean;
  watchdogSec: number;
  deferred: boolean;
  surface: string[];
  postconditions: Postcondition[];
}

export type VerificationParams = Record<string, unknown>;

function isPostconditionKind(value: unknown): value is PostconditionKind {
  return typeof value === 'string' && POSTCONDITION_KINDS.some((kind) => kind === value);
}

function parsePostcondition(value: unknown): Postcondition | null {
  if (!isJsonObject(value) || !isPostconditionKind(value.kind)) return null;
  if (typeof value.hard !== 'boolean') return null;
  const condition: Postcondition = { kind: value.kind, hard: value.hard };
  for (const key of ['key', 'expected', 'unit', 'path', 'pattern', 'metric'] as const) {
    if (value[key] === null && (key === 'key' || key === 'expected' || key === 'unit')) {
      condition[key] = null;
    } else if (typeof value[key] === 'string') {
      condition[key] = value[key];
    }
  }
  for (const key of ['windowMs', 'max', 'waitSec', 'maxRegressionPct'] as const) {
    if (typeof value[key] === 'number' && Number.isFinite(value[key])) condition[key] = value[key];
  }
  return condition;
}

function hasVerificationSpecShape(value: Record<string, unknown>): boolean {
  const hasMeta = typeof value.actionId === 'string'
    && typeof value.verifyAfterMs === 'number'
    && typeof value.rollbackOnFail === 'boolean';
  const hasFlags = typeof value.watchdogSec === 'number' && typeof value.deferred === 'boolean';
  const surfaceOk = Array.isArray(value.surface)
    && value.surface.every((item) => typeof item === 'string');
  return hasMeta && hasFlags && surfaceOk && Array.isArray(value.postconditions);
}

export function parseVerificationSpec(value: unknown): VerificationSpec | null {
  if (!isJsonObject(value) || !hasVerificationSpecShape(value)) return null;
  const postconditions: Postcondition[] = [];
  const rawPostconditions = value.postconditions as unknown[];
  for (const item of rawPostconditions) {
    const condition = parsePostcondition(item);
    if (!condition) return null;
    postconditions.push(condition);
  }
  return {
    actionId: value.actionId as string,
    verifyAfterMs: Math.max(0, value.verifyAfterMs as number),
    rollbackOnFail: value.rollbackOnFail as boolean,
    watchdogSec: Math.max(0, value.watchdogSec as number),
    deferred: value.deferred as boolean,
    surface: value.surface as string[],
    postconditions,
  };
}

export const VERIFICATION_CONTRACTS: Readonly<Record<string, VerificationSpec>> = Object.freeze({
  'action.app_optimisation': {
    actionId: 'action.app_optimisation',
    verifyAfterMs: 200,
    rollbackOnFail: false,
    watchdogSec: 30,
    deferred: false,
    surface: ['process_affinity', 'oom_score_adj'],
    postconditions: [],
  },
  'action.block_readahead': {
    actionId: 'action.block_readahead',
    verifyAfterMs: 200,
    rollbackOnFail: false,
    watchdogSec: 30,
    deferred: false,
    surface: ['read_ahead_kb'],
    postconditions: [],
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
    verifyAfterMs: 1_000,
    rollbackOnFail: true,
    watchdogSec: 30,
    deferred: false,
    surface: ['service'],
    postconditions: [{ kind: 'service_active', unit: null, expected: 'inactive', hard: true }],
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

function fillPostconditionParams(condition: Postcondition, params: VerificationParams): void {
  if (condition.expected === null && params.expected != null) {
    condition.expected = String(params.expected);
  }
  if (typeof params.key === 'string') {
    const keyUnset = condition.key == null || condition.key === 'vm.swappiness';
    if (keyUnset) {
      condition.key = params.key.includes('.') ? params.key : `vm.${params.key}`;
    }
  }
  if (condition.unit === null && typeof params.unit === 'string') condition.unit = params.unit;
  if (condition.path && typeof params.path === 'string') condition.path = params.path;
  if (condition.expected === null && params.contains != null) {
    condition.expected = String(params.contains);
  }
}

export function getVerificationSpec(
  actionType: unknown,
  params: VerificationParams = {},
): VerificationSpec | null {
  if (typeof actionType !== 'string') return null;
  const base = VERIFICATION_CONTRACTS[actionType];
  if (!base) return null;
  const spec = structuredClone(base);
  for (const condition of spec.postconditions) {
    fillPostconditionParams(condition, params);
  }
  return spec;
}

export function mapFixTypeToActionType(
  fixType: unknown,
  params: VerificationParams = {},
): { actionType: string; spec: VerificationSpec | null } {
  const normalizedFixType = typeof fixType === 'string' ? fixType : 'unknown';
  const map: Readonly<Record<string, string>> = {
    applySetting: 'action.set_swappiness',
    applyProfile: 'action.apply_profile',
    maskService: 'action.mask_service',
    setEpp: 'action.set_epp',
    applyZramVmTuning: 'action.set_swappiness',
  };
  const actionType = map[normalizedFixType] ?? `action.${normalizedFixType}`;
  if (normalizedFixType === 'applySetting' && typeof params.key === 'string') {
    return {
      actionType: `action.sysctl.${params.key}`,
      spec: getVerificationSpec('action.set_swappiness', {
        key: params.key,
        expected: params.value,
      }),
    };
  }
  return { actionType, spec: getVerificationSpec(actionType, params) };
}

export default VERIFICATION_CONTRACTS;
