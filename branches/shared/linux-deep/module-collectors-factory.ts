// Shared factory for linux-v6 / linux-v7 module collector registries.
import type { ModuleCollector } from './orchestrator-common.js';

export interface ServiceOptions {
  readonly query?: string;
}

export type ModuleCollectorEntry<TOptions = ServiceOptions> = readonly [
  moduleKey: string,
  collect: ModuleCollector<TOptions>['collect'],
];

export type ModuleCollectorRecord<TOptions = ServiceOptions> = Readonly<
  Record<string, ModuleCollector<TOptions>['collect']>
>;

/** Build a frozen ModuleCollector list from [moduleKey, collect] pairs. */
export function createModuleCollectors<TOptions = ServiceOptions>(
  entries: readonly ModuleCollectorEntry<TOptions>[],
): readonly ModuleCollector<TOptions>[] {
  return Object.freeze(
    entries.map(([moduleKey, collect]) => ({ moduleKey, collect })),
  );
}

/** Build a frozen ModuleCollector list from a moduleKey → collect record. */
export function createModuleCollectorsFromRecord<TOptions = ServiceOptions>(
  record: ModuleCollectorRecord<TOptions>,
): readonly ModuleCollector<TOptions>[] {
  return Object.freeze(
    Object.entries(record).map(([moduleKey, collect]) => ({ moduleKey, collect })),
  );
}
