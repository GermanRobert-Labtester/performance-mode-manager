// Thermal budget controller — sustained performance over short bursts.

import { planThermalBudget, normaliseThermalBudget } from '../codex/thermal-budget-planner.js';
import type { ThermalTelemetry, WorkloadAssessment } from './contracts.js';

type ThermalMode = 'balanced' | 'performance' | 'battery';

interface ThermalPlanUnavailable {
  readonly available: false;
  readonly reason: string;
  readonly current?: unknown;
}

interface ThermalPlanAvailable {
  readonly available: true;
  readonly current: unknown;
  readonly proposal: unknown;
  readonly tradeoff: string;
  readonly estimatedBurstEnergyJ: number | null;
}

type ThermalPlan = ThermalPlanUnavailable | ThermalPlanAvailable;
type ThermalAdvice = (ThermalPlan & {
  readonly workload?: string;
  readonly recommendation?: ThermalMode;
  readonly sustainedFocus?: boolean;
});

export function adviseThermalMode(
  workload: Partial<WorkloadAssessment> = {},
  telemetry: ThermalTelemetry = {},
): ThermalAdvice {
  const current = normaliseThermalBudget(telemetry);
  if (!current.sustainedW) {
    return { available: false, reason: 'Firmware power-limit telemetry unavailable.' };
  }
  let mode: ThermalMode = 'balanced';
  if (workload.primary === 'gaming' || workload.primary === 'rendering') mode = 'performance';
  if (workload.primary === 'idle' || telemetry.onBattery) mode = 'battery';
  const plan: ThermalPlan = planThermalBudget(telemetry, mode);
  return {
    ...plan,
    workload: workload.primary ?? 'general',
    recommendation: mode,
    sustainedFocus: mode !== 'performance',
  };
}

export function thermalBudgetSummary(
  telemetry: ThermalTelemetry = {},
  workload: Partial<WorkloadAssessment> = {},
) {
  const advice = adviseThermalMode(workload, telemetry);
  if (!advice.available || !advice.recommendation) return advice;
  return {
    ...advice,
    headline: advice.recommendation === 'performance'
      ? 'Favour burst performance — monitor thermals and fan noise.'
      : advice.recommendation === 'battery'
        ? 'Favour sustained efficiency — shorter boost windows.'
        : 'Keep firmware thermal balance.',
  };
}
