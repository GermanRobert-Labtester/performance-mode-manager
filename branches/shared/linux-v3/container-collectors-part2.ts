// Container collectors (part 2).
import os from 'os';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  parseLsnsOutput, detectContainerThrottle, parseOverlayMount,
  scoreRootlessContainer,
} from '../monitoring/container-cgroup-intelligence.js';
import {
  recordRows,
  parseLoginctlSessions,
  parsePodmanInspectSecurity,
} from './container-pure.js';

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
  let vols: Record<string, unknown>[] = [];
  let nets: Record<string, unknown>[] = [];
  try { vols = recordRows(JSON.parse(volumes ?? '[]')); } catch { vols = []; }
  try { nets = recordRows(JSON.parse(networks ?? '[]')); } catch { nets = []; }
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
async function inspectOneContainer(id: string) {
  const raw = await cmd('podman', ['inspect', id, '--format', 'json'], 10_000);
  try {
    const row: unknown = JSON.parse(raw ?? '[]');
    const obj = Array.isArray(row) ? row[0] : row;
    return obj ? parsePodmanInspectSecurity(obj) : null;
  } catch {
    return null;
  }
}

export async function inspectContainerSecurity() {
  const inspectRaw = await cmd('podman', ['ps', '-q'], 8000);
  const ids = String(inspectRaw ?? '').trim().split('\n').filter(Boolean).slice(0, 3);
  const inspected: ReturnType<typeof parsePodmanInspectSecurity>[] = [];
  for (const id of ids) {
    const parsed = await inspectOneContainer(id);
    if (parsed) inspected.push(parsed);
  }
  const scores = inspected.map(scoreRootlessContainer);
  const worst = scores.sort((a, b) => a.score - b.score)[0];
  const available = inspectRaw != null;
  const postureStatus = inspected.length ? (worst?.grade === 'D' ? 'warning' : 'ok') : 'info';
  const gradeStatus = worst ? (worst.score < 60 ? 'warning' : 'ok') : 'info';
  return {
    available,
    features: {
      33: makeFeature(
        postureStatus,
        { inspected, scores },
        inspected.length ? `SELinux/cap posture for ${inspected.length} container(s)` : 'No running containers to inspect',
        worst?.issues?.length ? worst.issues : [],
      ),
      37: makeFeature(
        gradeStatus,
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
  const cpuStatSamples: string[] = [];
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

