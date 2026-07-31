// Stability snapshot parsers (part 1) — watchdog, panic, OOM.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';

function parseSysctlValues(value: unknown): { readonly key: string; readonly current: number | null }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const key = textValue(candidate.key, 120);
    return key ? [{ key, current: finiteNumberOrNull(candidate.current) }] : [];
  });
}

function parseRecommendations(value: unknown): { readonly key: string; readonly recommended: number }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const key = textValue(candidate.key, 120);
    const recommended = finiteNumberOrNull(candidate.recommended);
    return key && recommended !== null ? [{ key, recommended }] : [];
  });
}

export function parseWatchdog(value: unknown): {
  readonly values: { readonly key: string; readonly current: number | null }[];
  readonly recommendations: { readonly key: string; readonly recommended: number }[];
  readonly hardware: { readonly devWatchdog: boolean; readonly sp5100Loaded: boolean };
  readonly systemdNote: string;
} | null {
  if (!isJsonObject(value)) return null;
  const hardware = isJsonObject(value.hardware) ? value.hardware : {};
  const systemd = isJsonObject(value.systemd) ? value.systemd : {};
  const recommended = isJsonObject(systemd.recommended) ? systemd.recommended : {};
  return {
    values: parseSysctlValues(value.values),
    recommendations: parseRecommendations(value.recommendations),
    hardware: { devWatchdog: hardware.devWatchdog === true, sp5100Loaded: hardware.sp5100Loaded === true },
    systemdNote: textValue(recommended.note) ?? '',
  };
}

export function parsePanic(value: unknown): {
  readonly panic: { readonly key: string; readonly current: number | null }[];
  readonly kdumpOperational: boolean;
} | null {
  if (!isJsonObject(value)) return null;
  const kdump = isJsonObject(value.kdump) ? value.kdump : {};
  return { panic: parseSysctlValues(value.panic), kdumpOperational: kdump.operational === true };
}

export function parseOom(value: unknown): {
  readonly events: readonly { readonly comm: string; readonly pid: number }[];
  readonly psiLevel: string;
  readonly suggestion: string | null;
} | null {
  if (!isJsonObject(value)) return null;
  const events = Array.isArray(value.events) ? value.events.slice(0, 30).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const comm = textValue(candidate.comm, 200);
    const pid = finiteNumberOrNull(candidate.pid);
    return comm && pid !== null && Number.isSafeInteger(pid) && pid > 0 ? [{ comm, pid }] : [];
  }) : [];
  const psi = isJsonObject(value.psi) ? value.psi : {};
  return { events, psiLevel: textValue(psi.level, 40) ?? 'unknown', suggestion: textValue(value.suggestion) };
}
