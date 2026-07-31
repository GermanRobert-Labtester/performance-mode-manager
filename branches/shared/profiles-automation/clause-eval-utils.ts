// Shared clause evaluation helpers.
import {
  POWER_SOURCES, SCREEN_STATES, NETWORK_STATES,
  type AutomationContext,
  type NetworkState,
  type PowerSource,
  type ScreenState,
} from './condition-types.js';

export function inHourRange(hour: number, startHour: number, endHour: number): boolean {
  if (!Number.isFinite(hour) || !Number.isFinite(startHour) || !Number.isFinite(endHour)) return false;
  if (startHour <= endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function matchDays(day: number, days: unknown): boolean {
  if (!Array.isArray(days) || days.length === 0) return true;
  return days.includes(day);
}

export function normalizeExecutable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const base = value.trim().toLowerCase().split('/').pop();
  return base && /^[a-z0-9._+-]{1,64}$/.test(base) ? base : null;
}

export function runningApps(context: AutomationContext): string[] {
  const apps = context.runningApps ?? context.runningExecutables ?? [];
  return Array.isArray(apps)
    ? apps.map(app => normalizeExecutable(app)).filter((app): app is string => app !== null)
    : [];
}

export function isPowerSource(value: unknown): value is PowerSource {
  return typeof value === 'string' && POWER_SOURCES.some(source => source === value);
}

export function isScreenState(value: unknown): value is ScreenState {
  return typeof value === 'string' && SCREEN_STATES.some(state => state === value);
}

export function isNetworkState(value: unknown): value is NetworkState {
  return typeof value === 'string' && NETWORK_STATES.some(state => state === value);
}
