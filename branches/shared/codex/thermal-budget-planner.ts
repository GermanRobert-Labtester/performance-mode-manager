// Pure thermal-budget modelling for Intel PL1/PL2/tau and AMD STAPM limits.

export interface ThermalBudgetInput {
  readonly platform?: string;
  readonly sustainedW?: number | null;
  readonly pl1W?: number | null;
  readonly stapmW?: number | null;
  readonly burstW?: number | null;
  readonly pl2W?: number | null;
  readonly fastW?: number | null;
  readonly tauSec?: number | null;
  readonly slowWindowSec?: number | null;
}

export type ThermalBudgetMode = 'balanced' | 'performance' | 'battery';

export interface NormalizedThermalBudget {
  readonly platform: 'amd' | 'intel' | 'unknown';
  readonly sustainedW: number | null;
  readonly burstW: number | null;
  readonly tauSec: number | null;
}

export type ThermalBudgetPlan =
  | { readonly available: false; readonly current: NormalizedThermalBudget; readonly reason: string }
  | {
    readonly available: true;
    readonly current: NormalizedThermalBudget;
    readonly proposal: {
      readonly mode: ThermalBudgetMode;
      readonly tauSec: number;
      readonly sustainedW: number;
      readonly burstW: number | null;
    };
    readonly tradeoff: string;
    readonly estimatedBurstEnergyJ: number | null;
  };

export function normaliseThermalBudget(input: ThermalBudgetInput = {}): NormalizedThermalBudget {
  const platform = input.platform === 'amd' ? 'amd' : input.platform === 'intel' ? 'intel' : 'unknown';
  const sustainedW = Number(input.sustainedW ?? input.pl1W ?? input.stapmW);
  const burstW = Number(input.burstW ?? input.pl2W ?? input.fastW);
  const tauSec = Number(input.tauSec ?? input.slowWindowSec);
  return { platform, sustainedW: Number.isFinite(sustainedW) && sustainedW > 0 ? sustainedW : null, burstW: Number.isFinite(burstW) && burstW > 0 ? burstW : null, tauSec: Number.isFinite(tauSec) && tauSec > 0 ? tauSec : null };
}

export function planThermalBudget(input: ThermalBudgetInput, mode: ThermalBudgetMode = 'balanced'): ThermalBudgetPlan {
  const current = normaliseThermalBudget(input);
  if (!current.tauSec || !current.sustainedW) return { available: false, current, reason: 'Firmware power-limit telemetry is unavailable.' };
  const multiplier = mode === 'performance' ? 1.5 : mode === 'battery' ? 0.6 : 1;
  const tauSec = Math.round(Math.max(1, Math.min(180, current.tauSec * multiplier)));
  const sustainedW = mode === 'performance' ? Math.round(current.sustainedW * 1.1) : mode === 'battery' ? Math.round(current.sustainedW * 0.8) : current.sustainedW;
  return {
    available: true, current, proposal: { mode, tauSec, sustainedW, burstW: current.burstW },
    tradeoff: mode === 'performance' ? 'Extends boost and may increase chassis heat and fan noise.' : mode === 'battery' ? 'Shortens boost to reduce heat and battery drain after short bursts.' : 'Keeps the firmware-provided balance of burst performance and heat.',
    estimatedBurstEnergyJ: current.burstW ? Math.round(current.burstW * tauSec) : null,
  };
}
