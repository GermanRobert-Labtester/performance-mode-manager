// Container / session intelligence — features 21–38 (podman, buildah, skopeo, loginctl).

import os from 'os';
import {
  cmd, readSys, makeFeature, mergeCollectorResults,
} from './helpers.js';
import {
  parseLsnsOutput, detectContainerThrottle, parseOverlayMount,
  scoreRootlessContainer,
} from '../monitoring/container-cgroup-intelligence.js';
import { parseDockerPsLine, parseDockerStatsLine } from '../monitoring/docker-intelligence.js';

export function parsePodmanPsJson(text) {
  try {
    const rows = JSON.parse(text || '[]');
    return Array.isArray(rows) ? rows : [rows];
  } catch {
    return String(text ?? '').split('\n').map(parseDockerPsLine).filter(Boolean);
  }
}

export function parsePodmanInfoRootless(info = {}) {
  const host = info.host ?? info.Host ?? {};
  const rootless = host.rootless ?? info.rootless ?? null;
  const cgroupManager = host.cgroupManager ?? info.cgroupManager ?? null;
  return {
    rootless: Boolean(rootless),
    cgroupManager,
    security: info.security ?? {},
    registries: info.registries ?? {},
  };
}

export function parseBuildahImages(text) {
  const images = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s{2,}/);
    if (cols.length < 3 || cols[0] === 'IMAGE ID') continue;
    images.push({
      id: cols[0]?.slice(0, 12),
      name: cols[1],
      created: cols[2],
      size: cols[3] ?? null,
    });
  }
  return images;
}

export function parseLoginctlSessions(text) {
  const sessions = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    sessions.push({
      session: cols[0],
      uid: Number.parseInt(cols[1], 10),
      user: cols[2],
      seat: cols[3] === '-' ? null : cols[3],
    });
  }
  return sessions;
}

export function parsePodmanInspectSecurity(inspect = {}) {
  const config = inspect.Config ?? inspect.config ?? {};
  const hostConfig = inspect.HostConfig ?? inspect.hostConfig ?? {};
  return {
    user: config.User ?? 'root',
    runningAsRoot: !config.User || config.User === 'root' || config.User === '0',
    privileged: Boolean(hostConfig.Privileged),
    capAdd: hostConfig.CapAdd ?? [],
    userNamespace: Boolean(hostConfig.UsernsMode && hostConfig.UsernsMode !== 'host'),
    selinuxLabel: inspect.ProcessLabel ?? inspect.processLabel ?? null,
  };
}

export async function inspectPodmanRuntime() {
  const version = await cmd('podman', ['version', '--format', 'json']);
  const which = await cmd('which', ['podman']);
  let parsed = null;
  try { parsed = JSON.parse(version ?? '{}'); } catch { /* ignore */ }
  const available = Boolean(which?.trim());
  return {
    available,
    features: {
      21: makeFeature(
        available ? 'ok' : 'unavailable',
        { version: parsed?.Client?.Version ?? parsed?.Version ?? version?.trim().slice(0, 120) },
        available ? `Podman ${parsed?.Client?.Version ?? 'present'}` : 'Podman not installed',
        !available ? ['Install podman for rootless container diagnostics'] : [],
      ),
    },
  };
}

export async function inspectPodmanInventory() {
  const psJson = await cmd('podman', ['ps', '-a', '--format', 'json'], 15_000);
  const podPs = await cmd('podman', ['pod', 'ps', '--format', 'json'], 12_000);
  const containers = parsePodmanPsJson(psJson ?? '[]');
  let pods = [];
  try { pods = JSON.parse(podPs ?? '[]'); } catch { pods = []; }
  const running = containers.filter(c => /up|running/i.test(c.Status ?? c.status ?? ''));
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
        { pods: Array.isArray(pods) ? pods.slice(0, 12) : [], count: Array.isArray(pods) ? pods.length : 0 },
        `${Array.isArray(pods) ? pods.length : 0} podman pods`,
        [],
      ),
    },
  };
}

export async function inspectPodmanRootless() {
  const infoRaw = await cmd('podman', ['info', '--format', 'json'], 12_000);
  let info = {};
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
  let rows = [];
  try { rows = JSON.parse(stats ?? '[]'); } catch {
    rows = String(stats ?? '').split('\n').map(parseDockerStatsLine).filter(Boolean);
  }
  const heavy = rows.filter(r => (r.CPU ?? r.cpuPercent ?? 0) > 80 || (r.MemPerc ?? r.memPercent ?? 0) > 85);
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

export async function inspectOverlayAndNamespaces() {
  const mounts = await readSys('/proc/mounts');
  const overlayLines = String(mounts ?? '').split('\n').filter(l => /\boverlay\b/.test(l));
  const overlays = overlayLines.map(parseOverlayMount).filter(o => o.upper || o.lower);
  const heavy = overlays.filter(o => o.heavy);
  const lsns = await cmd('lsns', ['--output', 'TYPE,NSID,PID,COMMAND'], 10_000);
  const ns = parseLsnsOutput(lsns ?? '');
  const available = mounts != null || lsns != null;
  return {
    available,
    features: {
      28: makeFeature(
        heavy.length ? 'warning' : 'ok',
        { overlays: overlays.slice(0, 10), heavy: heavy.length },
        `${overlays.length} overlay mounts; ${heavy.length} with >20 lower layers`,
        heavy.length ? ['Reduce image layers or use volume mounts for hot paths'] : [],
      ),
      32: makeFeature(
        ns.total > 0 ? 'ok' : 'info',
        { byType: ns.byType, sample: ns.namespaces.slice(0, 8) },
        `${ns.total} namespaces via lsns`,
        [],
      ),
    },
  };
}

export async function inspectLoginctlSessions() {
  const sessions = await cmd('loginctl', ['list-sessions', '--no-legend']);
  const user = os.userInfo().username;
  const linger = await cmd('loginctl', ['show-user', user, '-p', 'Linger']);
  const parsed = parseLoginctlSessions(sessions ?? '');
  const available = sessions != null;
  return {
    available,
    features: {
      29: makeFeature(
        available ? 'ok' : 'unavailable',
        { sessions: parsed, count: parsed.length },
        `${parsed.length} systemd-logind sessions`,
        [],
      ),
      30: makeFeature(
        linger != null ? 'info' : 'unavailable',
        { user, linger: linger?.trim() },
        linger?.trim() ?? 'User linger state unknown',
        /Linger=yes/i.test(linger ?? '') ? ['Lingering enabled — user services survive logout'] : [],
      ),
    },
  };
}

export async function inspectPodmanVolumesNetworks() {
  const volumes = await cmd('podman', ['volume', 'ls', '--format', 'json'], 10_000);
  const networks = await cmd('podman', ['network', 'ls', '--format', 'json'], 10_000);
  let vols = [];
  let nets = [];
  try { vols = JSON.parse(volumes ?? '[]'); } catch { vols = []; }
  try { nets = JSON.parse(networks ?? '[]'); } catch { nets = []; }
  const available = volumes != null || networks != null;
  return {
    available,
    features: {
      31: makeFeature(
        available ? 'ok' : 'unavailable',
        { volumes: vols.slice(0, 12), count: vols.length, networks: nets.slice(0, 12), networkCount: nets.length },
        `${vols.length} podman volumes, ${nets.length} networks`,
        vols.length > 30 ? ['Audit unused volumes — podman volume prune — guidance only'] : [],
      ),
    },
  };
}

export async function inspectContainerSecurity() {
  const inspectRaw = await cmd('podman', ['ps', '-q'], 8000);
  const ids = String(inspectRaw ?? '').trim().split('\n').filter(Boolean).slice(0, 3);
  const inspected = [];
  for (const id of ids) {
    const raw = await cmd('podman', ['inspect', id, '--format', 'json'], 10_000);
    try {
      const row = JSON.parse(raw ?? '[]');
      const obj = Array.isArray(row) ? row[0] : row;
      if (obj) inspected.push(parsePodmanInspectSecurity(obj));
    } catch { /* ignore */ }
  }
  const scores = inspected.map(scoreRootlessContainer);
  const worst = scores.sort((a, b) => a.score - b.score)[0];
  const available = inspectRaw != null;
  return {
    available,
    features: {
      33: makeFeature(
        inspected.length ? (worst?.grade === 'D' ? 'warning' : 'ok') : 'info',
        { inspected, scores },
        inspected.length ? `SELinux/cap posture for ${inspected.length} container(s)` : 'No running containers to inspect',
        worst?.issues?.length ? worst.issues : [],
      ),
      37: makeFeature(
        worst ? (worst.score < 60 ? 'warning' : 'ok') : 'info',
        { scores, worst },
        worst ? `Rootless security grade ${worst.grade} (${worst.score}/100)` : 'Rootless score n/a',
        worst?.issues ?? [],
      ),
      34: makeFeature(
        ids.length ? 'info' : 'unavailable',
        { sampleIds: ids },
        ids.length
          ? 'Use podman generate systemd for user units — guidance only'
          : 'No containers for systemd unit generation hint',
        ids.length ? ['Prefer quadlet or user systemd units over manual podman run'] : [],
      ),
    },
  };
}

export async function inspectContainerThrottle() {
  const slice = await readSys('/sys/fs/cgroup/user.slice/user.slice');
  const cpuStatSamples = [];
  if (slice) {
    for (const line of String(slice).split('\n').slice(0, 8)) {
      const m = /cpu\.stat/.exec(line);
      if (m) cpuStatSamples.push(line);
    }
  }
  const podCgroup = await cmd('podman', ['ps', '--format', '{{.Names}}'], 8000);
  const throttled = detectContainerThrottle(
    cpuStatSamples.map((s, i) => ({ path: `sample-${i}`, cpuStat: s, name: `cg-${i}` })),
  );
  const available = podCgroup != null || slice != null;
  return {
    available,
    features: {
      38: makeFeature(
        throttled.length ? 'warning' : 'ok',
        { throttled, podNames: String(podCgroup ?? '').trim().split('\n').filter(Boolean).slice(0, 8) },
        throttled.length
          ? `${throttled.length} cgroups show CPU throttling`
          : 'No heavy container cgroup throttling in sample',
        throttled.length ? ['Raise podman --cpus quota or reduce host CPU contention'] : [],
      ),
    },
  };
}

export async function collectContainerIntelligence() {
  const parts = await Promise.all([
    inspectPodmanRuntime(),
    inspectPodmanInventory(),
    inspectPodmanRootless(),
    inspectPodmanResources(),
    inspectBuildahSkopeo(),
    inspectOverlayAndNamespaces(),
    inspectLoginctlSessions(),
    inspectPodmanVolumesNetworks(),
    inspectContainerSecurity(),
    inspectContainerThrottle(),
  ]);
  return mergeCollectorResults(...parts);
}