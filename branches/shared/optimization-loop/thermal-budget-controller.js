// Thermal budget controller — sustained performance over short bursts.

import { planThermalBudget, normaliseThermalBudget } from '../codex/thermal-budget-planner.js';

export function adviseThermalMode(workload = {}, telemetry = {}) {
  const current = normaliseThermalBudget(telemetry);
  if (!current.sustainedW) {
    return { available: false, reason: 'Firmware power-limit telemetry unavailable.' };
  }
  let mode = 'balanced';
  if (workload.primary === 'gaming' || workload.primary === 'rendering') mode = 'performance';
  if (workload.primary === 'idle' || telemetry.onBattery) mode = 'battery';
  const plan = planThermalBudget(telemetry, mode);
  return {
    ...plan,
    workload: workload.primary ?? 'general',
    recommendation: mode,
    sustainedFocus: mode !== 'performance',
  };
}

export function thermalBudgetSummary(telemetry = {}, workload = {}) {
  const advice = adviseThermalMode(workload, telemetry);
  if (!advice.available) return advice;
  return {
    ...advice,
    headline: advice.recommendation === 'performance'
      ? 'Favour burst performance — monitor thermals and fan noise.'
      : advice.recommendation === 'battery'
        ? 'Favour sustained efficiency — shorter boost windows.'
        : 'Keep firmware thermal balance.',
  };
}