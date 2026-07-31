// Factory for linux-v6 / linux-v7 style orchestrator services.

import {
  buildOrchestratorSnapshot,
  runModuleCollectors,
  type ModuleCollector,
  type ModuleResult,
} from './orchestrator-common.js';
import type { FeatureMetaLike } from './snapshot-meta.js';

export type CatalogFeature = FeatureMetaLike & {
  readonly moduleKey: string;
  readonly collector: string;
};

export function createVersionedLinuxService<TOptions extends { readonly query?: string }>(config: {
  readonly collectors: readonly ModuleCollector<TOptions>[];
  readonly features: readonly CatalogFeature[];
  readonly countImplemented: () => unknown;
  readonly collectCross: (args: {
    readonly snapshots: readonly ModuleResult[];
    readonly query?: unknown;
  }) => Promise<{ readonly available?: boolean } & Record<string, unknown>>;
  readonly explainQuery: (query: unknown, features: unknown) => unknown;
}) {
  class VersionedLinuxService {
    async getSnapshot(options: TOptions = {} as TOptions) {
      const moduleResults = await runModuleCollectors(config.collectors, options);
      const cross = await config.collectCross({
        snapshots: moduleResults,
        query: options.query,
      });
      return buildOrchestratorSnapshot({
        moduleResults,
        catalogFeatures: config.features,
        catalogStats: config.countImplemented(),
        cross,
      });
    }

    async explain(query: unknown) {
      const normalizedQuery = typeof query === 'string' ? query : String(query ?? '');
      const snap = await this.getSnapshot({ query: normalizedQuery } as TOptions);
      return config.explainQuery(query, snap.features ?? {});
    }
  }

  return {
    Service: VersionedLinuxService,
    getSnapshot: (options: TOptions = {} as TOptions) => new VersionedLinuxService().getSnapshot(options),
    createService: (_options?: TOptions) => new VersionedLinuxService(),
  };
}
