// Route dispatch for the local headless JSON API.
import { getLinuxV3Snapshot } from './linux-v3/index.js';
import { getLinuxV4Snapshot } from './linux-v4/index.js';
import { getLinuxV5Snapshot } from './linux-v5/index.js';
import { getLinuxV6Snapshot } from './linux-v6/index.js';
import { getLinuxV7Snapshot } from './linux-v7/index.js';
import type { AppOptimizationService } from './app-optimization/app-optimization-service.js';

export interface HeadlessRequest {
  readonly id?: unknown;
  readonly method?: string;
  readonly path?: string;
  /** Shared secret for POST mutators (also accepted as body.token). */
  readonly token?: unknown;
  readonly body?: {
    readonly action?: string;
    readonly enabled?: boolean;
    readonly ruleId?: string;
    readonly pid?: unknown;
    readonly token?: unknown;
    readonly [key: string]: unknown;
  } | null;
  readonly [key: string]: unknown;
}

type Optimizer = Pick<AppOptimizationService, 'getSnapshot' | 'startWatcher' | 'stopWatcher' | 'applyLiveRule'>;

export interface HeadlessDeps {
  readonly stats: () => unknown | Promise<unknown>;
  readonly psi: () => unknown | Promise<unknown>;
  readonly optimizer: Optimizer;
  readonly assertMutationAuthorized: (request: HeadlessRequest | null | undefined) => void;
}

type SnapshotFn = () => Promise<{ features?: Record<number, unknown> | null } | null | undefined>;

async function linuxFeature(
  getSnapshot: SnapshotFn,
  route: string,
  notFoundStyle: 'null' | 'error',
): Promise<unknown> {
  const id = Number.parseInt(String(route.split('/').pop()), 10);
  const snap = await getSnapshot();
  const feature = snap?.features?.[id];
  if (feature !== undefined) return feature;
  return notFoundStyle === 'null' ? null : { error: 'feature-not-found', id };
}

function buildGetHandlers(deps: HeadlessDeps): {
  readonly exact: Readonly<Record<string, () => unknown | Promise<unknown>>>;
  readonly prefixes: readonly { readonly prefix: string; readonly handle: (route: string) => Promise<unknown> }[];
} {
  return {
    exact: {
      '/status': () => deps.stats(),
      '/metrics/psi': () => deps.psi(),
      '/app-optimizations': () => deps.optimizer.getSnapshot(),
      '/linux-v3': () => getLinuxV3Snapshot(),
      '/linux-v4': () => getLinuxV4Snapshot(),
      '/linux-v5': () => getLinuxV5Snapshot(),
      '/linux-v6': () => getLinuxV6Snapshot(),
      '/linux-v7': () => getLinuxV7Snapshot(),
    },
    prefixes: [
      { prefix: '/linux-v3/feature/', handle: route => linuxFeature(getLinuxV3Snapshot, route, 'null') },
      { prefix: '/linux-v4/feature/', handle: route => linuxFeature(getLinuxV4Snapshot, route, 'null') },
      { prefix: '/linux-v5/feature/', handle: route => linuxFeature(getLinuxV5Snapshot, route, 'null') },
      { prefix: '/linux-v6/feature/', handle: route => linuxFeature(getLinuxV6Snapshot, route, 'error') },
      { prefix: '/linux-v7/feature/', handle: route => linuxFeature(getLinuxV7Snapshot, route, 'error') },
    ],
  };
}

async function handleGet(
  route: string | undefined,
  deps: HeadlessDeps,
): Promise<unknown | undefined> {
  if (!route) return undefined;
  const { exact, prefixes } = buildGetHandlers(deps);
  const exactHandler = exact[route];
  if (exactHandler) return exactHandler();
  const prefixHit = prefixes.find(entry => route.startsWith(entry.prefix));
  return prefixHit ? prefixHit.handle(route) : undefined;
}

async function handlePostApply(
  request: HeadlessRequest | null | undefined,
  deps: HeadlessDeps,
): Promise<unknown> {
  // Auth before allowlist so unauthenticated probes never reach mutators.
  deps.assertMutationAuthorized(request);
  if (request?.body?.action === 'app-optimizer-watcher') {
    return request.body.enabled ? deps.optimizer.startWatcher() : deps.optimizer.stopWatcher();
  }
  if (request?.body?.action === 'app-optimizer-apply') {
    if (typeof request.body.ruleId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(request.body.ruleId)) {
      throw new Error('Invalid optimizer rule id');
    }
    const pid = Number(request.body.pid);
    if (!Number.isSafeInteger(pid) || pid <= 2 || pid > 2 ** 22) {
      throw new Error('Invalid pid');
    }
    return deps.optimizer.applyLiveRule(request.body.ruleId, pid);
  }
  throw new Error('Action is not allowlisted');
}

export async function dispatchHeadlessRequest(
  request: HeadlessRequest | null | undefined,
  deps: HeadlessDeps,
): Promise<unknown> {
  const method = request?.method ?? 'GET';
  const route = request?.path;
  if (method === 'GET') {
    const result = await handleGet(route, deps);
    if (result !== undefined) return result;
  }
  if (method === 'POST' && route === '/actions/apply') {
    return handlePostApply(request, deps);
  }
  throw new Error('Unknown route');
}
