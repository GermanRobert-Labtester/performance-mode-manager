// Shared orchestrator helpers for linux-v6 / linux-v7 style services.

import { sanitizeErrorMessage } from '../safe-error.js';
import type { CollectorResult, FeatureMap } from './helpers.js';
import { fillMissingFeatures, mapFeatureMeta, mapModuleSummaries, type FeatureMetaLike } from './snapshot-meta.js';

export interface ModuleCollector<TOptions> {
  readonly moduleKey: string;
  readonly collect: (options?: TOptions) => Promise<CollectorResult>;
}

export interface ModuleResult {
  readonly moduleKey: string;
  readonly available: boolean;
  readonly features: FeatureMap;
  readonly error?: string;
}

export async function runModuleCollectors<TOptions>(
  collectors: readonly ModuleCollector<TOptions>[],
  options: TOptions,
): Promise<ModuleResult[]> {
  return Promise.all(
    collectors.map(async ({ moduleKey, collect }) => {
      try {
        const result = await collect(options);
        return {
          moduleKey,
          available: Boolean(result?.available),
          features: result?.features ?? {},
        };
      } catch (error) {
        return {
          moduleKey,
          available: false,
          features: {},
          error: sanitizeErrorMessage(error).slice(0, 240) || 'collector failed',
        };
      }
    }),
  );
}

export function mergeModuleFeatures(moduleResults: readonly ModuleResult[]): FeatureMap {
  const features: FeatureMap = {};
  for (const mod of moduleResults) Object.assign(features, mod.features ?? {});
  return features;
}

export function buildOrchestratorSnapshot(args: {
  readonly moduleResults: readonly ModuleResult[];
  readonly catalogFeatures: readonly (FeatureMetaLike & { readonly moduleKey: string; readonly collector: string })[];
  readonly catalogStats: unknown;
  readonly cross: { readonly available?: boolean } & Record<string, unknown>;
  readonly features?: FeatureMap;
}) {
  const features = args.features ?? mergeModuleFeatures(args.moduleResults);
  fillMissingFeatures(features as Record<number, unknown>, args.catalogFeatures);
  const timestamp = Date.now();
  return {
    timestamp,
    available: args.moduleResults.some(m => m.available) || Boolean(args.cross.available),
    catalog: args.catalogStats,
    featureMeta: mapFeatureMeta(args.catalogFeatures),
    featureCount: Object.keys(features).length,
    modules: mapModuleSummaries(args.moduleResults),
    features,
    crossSubsystem: args.cross,
  };
}
