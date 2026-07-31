// Clause handlers: time, power, battery, temperature.
import type { AutomationContext } from './condition-types.js';
import {
  inHourRange, matchDays, isPowerSource,
} from './clause-eval-utils.js';
import type { ClauseEvaluation } from './clause-eval-types.js';

type ClauseHandler = (
  clause: Record<string, unknown>,
  context: AutomationContext,
) => ClauseEvaluation;

function evalAcPower(onAc: boolean, onBattery: boolean): ClauseEvaluation {
  const ok = onAc && !onBattery;
  return { matched: ok, reason: ok ? 'on AC' : 'not on AC' };
}

function evalBatteryPower(onBattery: boolean): ClauseEvaluation {
  const ok = onBattery;
  return { matched: ok, reason: ok ? 'on battery' : 'not on battery' };
}

function evalLowBattery(
  onBattery: boolean,
  pct: unknown,
  lowThreshold: number,
): ClauseEvaluation {
  const ok = onBattery && typeof pct === 'number' && Number.isFinite(pct) && pct < lowThreshold;
  return { matched: ok, reason: ok ? `battery ${pct}%` : `battery not low (${pct}%)` };
}

function resolveLowThreshold(clause: Record<string, unknown>, context: AutomationContext): number {
  if (typeof clause.lowBelowPercent === 'number' && Number.isFinite(clause.lowBelowPercent)) {
    return clause.lowBelowPercent;
  }
  if (typeof context.lowBatteryThreshold === 'number' && Number.isFinite(context.lowBatteryThreshold)) {
    return context.lowBatteryThreshold;
  }
  return 20;
}

function evalPowerSource(clause: Record<string, unknown>, context: AutomationContext): ClauseEvaluation {
  const source = clause.source;
  if (!isPowerSource(source)) return { matched: false, reason: 'invalid power source' };
  const onBattery = context.onBattery === true;
  const onAc = context.onAc === true || (!onBattery && context.hasBattery !== false);
  if (source === 'ac') return evalAcPower(onAc, onBattery);
  if (source === 'battery') return evalBatteryPower(onBattery);
  return evalLowBattery(onBattery, context.batteryPercent, resolveLowThreshold(clause, context));
}

export const HANDLERS_A: Readonly<Record<string, ClauseHandler>> = {
  time: (clause, context) => {
    const hour = typeof context.hour === 'number' && Number.isFinite(context.hour)
      ? context.hour
      : new Date().getHours();
    const day = typeof context.dayOfWeek === 'number' && Number.isFinite(context.dayOfWeek)
      ? context.dayOfWeek
      : new Date().getDay();
    const start = Number(clause.startHour);
    const end = Number(clause.endHour);
    const ok = inHourRange(hour, start, end) && matchDays(day, clause.days);
    return { matched: ok, reason: ok ? `hour ${hour}` : `hour ${hour} outside ${start}-${end}` };
  },
  power_source: evalPowerSource,
  battery_percent: (clause, context) => {
    const pct = context.batteryPercent;
    const below = Number(clause.below);
    if (typeof pct !== 'number' || !Number.isFinite(pct) || !Number.isFinite(below)) {
      return { matched: false, reason: 'battery unknown' };
    }
    const ok = pct < below;
    return { matched: ok, reason: ok ? `battery ${pct}% < ${below}%` : `battery ${pct}%` };
  },
  temperature: (clause, context) => {
    const temp = context.cpuTempC ?? context.tempC;
    const above = Number(clause.aboveC ?? clause.maxC);
    if (typeof temp !== 'number' || !Number.isFinite(temp) || !Number.isFinite(above)) {
      return { matched: false, reason: 'temperature unknown' };
    }
    const ok = temp >= above;
    return { matched: ok, reason: ok ? `CPU ${temp}°C` : `CPU ${temp}°C below ${above}°C` };
  },
};
