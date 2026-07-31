// Shared snapshot envelope helpers for linux-deep / v3 / v4 orchestrators.

export interface FeatureMetaLike {
  readonly id: number;
  readonly subsystem: string;
  readonly title: string;
  readonly complexity: string;
}

export interface ModuleResultLike {
  readonly moduleKey?: string;
  readonly available?: boolean;
  readonly features?: Readonly<Record<string, unknown>>;
  readonly error?: string;
}

export function mapFeatureMeta(features: readonly FeatureMetaLike[]) {
  return features.map(f => ({
    id: f.id,
    subsystem: f.subsystem,
    title: f.title,
    complexity: f.complexity,
  }));
}

export function mapModuleSummaries(moduleResults: readonly ModuleResultLike[]) {
  return moduleResults.map(m => ({
    moduleKey: m.moduleKey,
    available: m.available,
    featureIds: Object.keys(m.features ?? {})
      .map(k => Number.parseInt(k, 10))
      .filter(Number.isFinite),
    ...(m.error !== undefined ? { error: m.error } : {}),
  }));
}

export function fillMissingFeatures<T extends { readonly id: number; readonly moduleKey: string; readonly collector: string; readonly title: string }>(
  features: Record<number, unknown>,
  catalog: readonly T[],
): void {
  for (const meta of catalog) {
    if (!features[meta.id]) {
      features[meta.id] = {
        status: 'unavailable',
        data: { moduleKey: meta.moduleKey, collector: meta.collector },
        narrative: `${meta.title} collector did not emit a result`,
        recommendations: [],
      };
    }
  }
}
