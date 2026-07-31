import type { IpcRegistrar } from './contracts.js';
import type { MainProcessDependencies } from '../main.js';
import { collectLinuxFeatureHits } from './linux-feature-explain.js';

type Deps = MainProcessDependencies;

export interface LinuxVersionSnapshotService {
  getSnapshot(opts: { query?: string; etcQuery?: string }): Promise<{ features: unknown }>;
}

export interface LinuxVersionIpcConfig {
  /** Channel stem, e.g. 'LinuxV4' → getLinuxV4Snapshot / explainLinuxV4 */
  readonly channel: string;
  /** Human label in empty-summary text, e.g. 'V4' */
  readonly versionLabel: string;
  readonly hitLimit: number;
  readonly getService: (deps: Deps) => LinuxVersionSnapshotService;
  readonly asQuery: (deps: Deps) => (query: unknown) => string | null | undefined;
  /** When true, pass query as both query and etcQuery (V3 style). */
  readonly includeEtcQuery?: boolean;
}

type VersionCallArgs = {
  service: LinuxVersionSnapshotService;
  asQuery: (query: unknown) => string | null | undefined;
  query: unknown;
  includeEtcQuery: boolean;
  logWarn: Deps['logWarn'];
  sanitizeErrorMessage: Deps['sanitizeErrorMessage'];
  channel: string;
};

type ExplainCallArgs = VersionCallArgs & {
  hitLimit: number;
  versionLabel: string;
};

async function getVersionSnapshot(args: VersionCallArgs): Promise<unknown> {
  const { service, asQuery, query, includeEtcQuery, logWarn, sanitizeErrorMessage, channel } = args;
  try {
    const q = asQuery(query);
    if (includeEtcQuery) {
      return await service.getSnapshot({ query: q ?? undefined, etcQuery: q ?? undefined });
    }
    return await service.getSnapshot({ query: q ?? undefined });
  } catch (error) {
    logWarn(`IPC get${channel}Snapshot failed:`, sanitizeErrorMessage(error));
    return { timestamp: Date.now(), available: false, error: sanitizeErrorMessage(error) };
  }
}

async function explainVersion(args: ExplainCallArgs): Promise<unknown> {
  const {
    service, asQuery, query, includeEtcQuery, hitLimit, versionLabel,
    logWarn, sanitizeErrorMessage, channel,
  } = args;
  try {
    const q = asQuery(query);
    if (!q) return { success: false, error: 'Query required' };
    const snap = includeEtcQuery
      ? await service.getSnapshot({ query: q, etcQuery: q })
      : await service.getSnapshot({ query: q });
    const hits = collectLinuxFeatureHits(snap.features, q, hitLimit);
    const summary = hits.length
      ? hits.slice(0, 5).map((h) => `[${h.id}] ${h.narrative}`).join(' ')
      : `No matching ${versionLabel} narratives for query.`;
    return { success: true, query: q, summary, hits };
  } catch (error) {
    logWarn(`IPC explain${channel} failed:`, sanitizeErrorMessage(error));
    return { success: false, error: sanitizeErrorMessage(error) };
  }
}

/** Shared get/explain registrar for Linux V3–V7 catalogue IPC channels. */
export function createLinuxVersionRegistrar(config: LinuxVersionIpcConfig): IpcRegistrar {
  const { channel, versionLabel, hitLimit, getService, asQuery, includeEtcQuery = false } = config;

  return (ipcMain, deps) => {
    const service = getService(deps);
    const queryFn = asQuery(deps);
    const { safeIpc, logWarn, sanitizeErrorMessage } = deps;

    ipcMain.handle(`get${channel}Snapshot`, async (_event, query) => safeIpc(async () =>
      getVersionSnapshot({
        service, asQuery: queryFn, query, includeEtcQuery, logWarn, sanitizeErrorMessage, channel,
      }),
    ));

    ipcMain.handle(`explain${channel}`, async (_event, query) => safeIpc(async () =>
      explainVersion({
        service, asQuery: queryFn, query, includeEtcQuery, hitLimit, versionLabel,
        logWarn, sanitizeErrorMessage, channel,
      }),
    ));
  };
}
