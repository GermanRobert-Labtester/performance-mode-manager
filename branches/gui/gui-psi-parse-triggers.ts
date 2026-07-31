// PSI anomaly/advice/trigger/correlation parsers.
import { isJsonObject } from '../shared/safe-json.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import type { Metric, Resource } from './gui-psi-parse.js';

function asResource(value: unknown): Resource | null {
  return value === 'cpu' || value === 'memory' || value === 'io' ? value : null;
}

function asMetric(value: unknown): Metric | null {
  return value === 'some' || value === 'full' ? value : null;
}

export function parseAnomalies(value: unknown): {
  readonly resource: Resource;
  readonly metric: Metric;
  readonly current: number;
  readonly baselineP99: number;
  readonly severity: 'warning' | 'critical';
}[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const resource = asResource(candidate.resource);
    const metric = asMetric(candidate.metric);
    const current = finiteNumberOrNull(candidate.current);
    const baselineP99 = finiteNumberOrNull(candidate.baselineP99);
    if (!resource || !metric || current === null || baselineP99 === null) return [];
    return [{
      resource,
      metric,
      current,
      baselineP99,
      severity: candidate.severity === 'critical' ? 'critical' : 'warning',
    }];
  });
}

export function parseAdvice(value: unknown): {
  readonly resource: Resource;
  readonly metric: Metric;
  readonly recommendedPct: number;
  readonly reason: string;
}[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const resource = asResource(candidate.resource);
    const metric = asMetric(candidate.metric);
    const recommendedPct = finiteNumberOrNull(candidate.recommendedPct);
    const reason = textValue(candidate.reason);
    if (!resource || !metric || recommendedPct === null || !reason) return [];
    return [{ resource, metric, recommendedPct, reason }];
  });
}

export function parseTriggers(value: unknown): {
  readonly id: string;
  readonly resource: Resource;
  readonly metric: Metric;
  readonly thresholdPct: number;
  readonly windowLabel: 'avg10';
  readonly action: string;
  readonly cooldownSec: number;
  readonly enabled: boolean;
}[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 24).flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const id = textValue(candidate.id);
    const resource = asResource(candidate.resource);
    const metric = asMetric(candidate.metric);
    const thresholdPct = finiteNumberOrNull(candidate.thresholdPct);
    const action = textValue(candidate.action);
    const cooldownSec = finiteNumberOrNull(candidate.cooldownSec);
    const idOk = Boolean(id && /^[a-z0-9_-]{1,64}$/i.test(id));
    const fieldsOk = Boolean(resource && metric && action);
    const thresholdOk = thresholdPct !== null && thresholdPct > 0 && thresholdPct <= 100;
    if (!idOk || !fieldsOk || !thresholdOk) return [];
    return [{
      id: id!,
      resource: resource!,
      metric: metric!,
      thresholdPct: thresholdPct!,
      windowLabel: 'avg10' as const,
      action: action!,
      cooldownSec: cooldownSec === null ? 60 : Math.min(3600, Math.max(10, Math.trunc(cooldownSec))),
      enabled: candidate.enabled !== false,
    }];
  });
}

export function parseKernelCorrelation(value: unknown): { readonly kind: string; readonly message: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const kind = textValue(candidate.kind);
    const message = textValue(candidate.message);
    return kind && message ? [{ kind, message }] : [];
  });
}

export function parseProcessSnapshots(value: unknown): {
  readonly capturedAt: number;
  readonly topMemory: readonly { readonly name: string }[];
}[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isJsonObject(candidate)) return [];
    const capturedAt = finiteNumberOrNull(candidate.capturedAt);
    if (capturedAt === null || capturedAt <= 0) return [];
    const topMemory = Array.isArray(candidate.topMemory)
      ? candidate.topMemory.flatMap((process) => {
        const name = isJsonObject(process) ? textValue(process.name) : null;
        return name ? [{ name }] : [];
      })
      : [];
    return [{ capturedAt, topMemory }];
  });
}
