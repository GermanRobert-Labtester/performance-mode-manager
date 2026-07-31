// Container / session intelligence — features 21–38 (podman, buildah, skopeo, loginctl).
// Async collectors extracted from container-intelligence.ts.
import os from 'os';
import {
  cmd, readSys, makeFeature, mergeCollectorResults,
} from './helpers.js';
import {
  parseLsnsOutput, detectContainerThrottle, parseOverlayMount,
  scoreRootlessContainer,
} from '../monitoring/container-cgroup-intelligence.js';
import { parseDockerPsLine, parseDockerStatsLine } from '../monitoring/docker-intelligence.js';
import type { CollectorResult } from './helpers.js';
import {
  recordValue,
  recordRows,
  firstValue,
  parsePodmanPsJson,
  parsePodmanInfoRootless,
  parseBuildahImages,
  parseLoginctlSessions,
  parsePodmanInspectSecurity,
} from './container-pure.js';

export async function inspectPodmanRuntime() {
  const version = await cmd('podman', ['version', '--format', 'json']);
  const which = await cmd('which', ['podman']);
  let parsed: Record<string, unknown> = {};
  try { parsed = recordValue(JSON.parse(version ?? '{}')); } catch { /* ignore */ }
  const client = recordValue(parsed.Client);
  const versionText = typeof client.Version === 'string'
    ? client.Version
    : typeof parsed.Version === 'string' ? parsed.Version : version?.trim().slice(0, 120);
  const available = Boolean(which?.trim());
  return {
    available,
    features: {
      21: makeFeature(
        available ? 'ok' : 'unavailable',
        { version: versionText },
        available ? `Podman ${versionText ?? 'present'}` : 'Podman not installed',
        !available ? ['Install podman for rootless container diagnostics'] : [],
      ),
    },
  };
}
export async function inspectPodmanInventory() {
  const psJson = await cmd('podman', ['ps', '-a', '--format', 'json'], 15_000);
  const podPs = await cmd('podman', ['pod', 'ps', '--format', 'json'], 12_000);
  const containers = parsePodmanPsJson(psJson ?? '[]');
  let pods: Record<string, unknown>[] = [];
  try { pods = recordRows(JSON.parse(podPs ?? '[]')); } catch { pods = []; }
  const running = containers.filter(container => /up|running/i.test(String(firstValue(container, 'Status', 'status') ?? '')));
  const available = psJson != null || podPs != null;
  return {
    available,
    features: {
      22: makeFeature(
        available ? 'ok' : 'unavailable',
        { total: containers.length, running: running.length, sample: containers.slice(0, 10) },
        `${containers.length} podman containers (${running.length} running)`,
        running.length > 20 ? ['High container count — review resource limits'] : [],
      ),
      23: makeFeature(
        available ? 'ok' : 'unavailable',
        { pods: pods.slice(0, 12), count: pods.length },
        `${pods.length} podman pods`,
        [],
      ),
    },
  };
}
export async function inspectPodmanRootless() {
  const infoRaw = await cmd('podman', ['info', '--format', 'json'], 12_000);
  let info: unknown = {};
  try { info = JSON.parse(infoRaw ?? '{}'); } catch { /* ignore */ }
  const parsed = parsePodmanInfoRootless(info);
  const available = infoRaw != null;
  return {
    available,
    features: {
      24: makeFeature(
        available ? (parsed.rootless ? 'ok' : 'info') : 'unavailable',
        parsed,
        parsed.rootless ? 'Podman running rootless' : 'Podman rootful or mode unknown',
        !parsed.rootless && available ? ['Prefer rootless podman for reduced breakout risk'] : [],
      ),
    },
  };
}
export async function inspectPodmanResources() {
  const stats = await cmd('podman', ['stats', '--no-stream', '--format', 'json'], 15_000);
  let rows: Record<string, unknown>[] = [];
  try { rows = recordRows(JSON.parse(stats ?? '[]')); } catch {
    rows = String(stats ?? '').split('\n').map(parseDockerStatsLine).filter((row): row is NonNullable<typeof row> => row != null).map(recordValue);
  }
  const heavy = rows.filter(row => Number(firstValue(row, 'CPU', 'cpuPercent') ?? 0) > 80
    || Number(firstValue(row, 'MemPerc', 'memPercent') ?? 0) > 85);
  const available = stats != null;
  return {
    available,
    features: {
      25: makeFeature(
        heavy.length ? 'warning' : 'ok',
        { containers: rows.slice(0, 12), heavy: heavy.length },
        `${rows.length} containers sampled; ${heavy.length} over resource pressure`,
        heavy.length ? ['Apply podman --cpus/--memory limits — guidance only'] : [],
      ),
    },
  };
}
export async function inspectBuildahSkopeo() {
  const buildah = await cmd('buildah', ['images', '--noheading'], 12_000);
  const buildahVer = await cmd('buildah', ['--version']);
  const skopeoVer = await cmd('skopeo', ['--version']);
  const skopeoInspect = await cmd('skopeo', ['inspect', 'docker://quay.io/podman/hello'], 15_000);
  const images = parseBuildahImages(buildah ?? '');
  const available = buildah != null || skopeoVer != null;
  return {
    available,
    features: {
      26: makeFeature(
        buildah != null ? 'ok' : 'unavailable',
        { images: images.slice(0, 15), count: images.length, version: buildahVer?.trim() },
        buildah != null ? `${images.length} buildah images` : 'buildah not available',
        [],
      ),
      27: makeFeature(
        skopeoVer != null ? 'ok' : 'unavailable',
        {
          version: skopeoVer?.trim(),
          registryReachable: Boolean(skopeoInspect),
        },
        skopeoVer != null ? 'skopeo registry inspect reachable' : 'skopeo not installed',
        !skopeoInspect && skopeoVer ? ['Check registry TLS/firewall if skopeo inspect fails'] : [],
      ),
      35: makeFeature(
        buildah != null ? 'info' : 'unavailable',
        { imageCount: images.length },
        'buildah image cache footprint',
        images.length > 50 ? ['Prune unused buildah images: buildah rmi --prune — guidance only'] : [],
      ),
      36: makeFeature(
        skopeoInspect != null ? 'ok' : 'info',
        { sample: skopeoInspect?.trim().slice(0, 300) },
        skopeoInspect ? 'skopeo remote image metadata available' : 'skopeo sync drift check needs registry access',
        [],
      ),
    },
  };
}

export {
  inspectOverlayAndNamespaces,
  inspectLoginctlSessions,
  inspectPodmanVolumesNetworks,
  inspectContainerSecurity,
  inspectContainerThrottle,
} from './container-collectors-part2.js';
