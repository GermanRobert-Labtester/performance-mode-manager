// Container / session intelligence — features 21–38 (podman, buildah, skopeo, loginctl).
// Pure + shared decls (async collectors live in container-intelligence.ts).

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

export function recordValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function recordRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(recordValue) : value == null ? [] : [recordValue(value)];
}

export function firstValue(record: Readonly<Record<string, unknown>>, ...keys: readonly string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined) return record[key];
  }
  return undefined;
}

export function parsePodmanPsJson(text: unknown): Record<string, unknown>[] {
  try {
    const rows: unknown = JSON.parse(String(text || '[]'));
    return recordRows(rows);
  } catch {
    return String(text ?? '').split('\n').map(parseDockerPsLine).filter((row): row is NonNullable<typeof row> => row != null).map(recordValue);
  }
}

export function parsePodmanInfoRootless(value: unknown = {}) {
  const info = recordValue(value);
  const host = recordValue(firstValue(info, 'host', 'Host'));
  const rootless = host.rootless ?? info.rootless ?? null;
  const cgroupManager = host.cgroupManager ?? info.cgroupManager ?? null;
  return {
    rootless: Boolean(rootless),
    cgroupManager,
    security: recordValue(info.security),
    registries: recordValue(info.registries),
  };
}

export function parseBuildahImages(text: unknown) {
  const images: Array<{ id: string; name: string; created: string; size: string | null }> = [];
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s{2,}/);
    if (cols.length < 3 || cols[0] === 'IMAGE ID') continue;
    images.push({
      id: cols[0]?.slice(0, 12) ?? '',
      name: cols[1] ?? '',
      created: cols[2] ?? '',
      size: cols[3] ?? null,
    });
  }
  return images;
}

export function parseLoginctlSessions(text: unknown) {
  const sessions: Array<{ session: string; uid: number; user: string; seat: string | null }> = [];
  for (const line of String(text ?? '').split('\n').filter(Boolean)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 4) continue;
    sessions.push({
      session: cols[0] ?? '',
      uid: Number.parseInt(cols[1] ?? '', 10),
      user: cols[2] ?? '',
      seat: cols[3] === '-' ? null : cols[3],
    });
  }
  return sessions;
}

export function parsePodmanInspectSecurity(value: unknown = {}) {
  const inspect = recordValue(value);
  const config = recordValue(firstValue(inspect, 'Config', 'config'));
  const hostConfig = recordValue(firstValue(inspect, 'HostConfig', 'hostConfig'));
  const user = typeof config.User === 'string' ? config.User : 'root';
  return {
    user,
    runningAsRoot: user === '' || user === 'root' || user === '0',
    privileged: Boolean(hostConfig.Privileged),
    capAdd: Array.isArray(hostConfig.CapAdd) ? hostConfig.CapAdd.filter((cap): cap is string => typeof cap === 'string') : [],
    userNamespace: Boolean(hostConfig.UsernsMode && hostConfig.UsernsMode !== 'host'),
    selinuxLabel: typeof firstValue(inspect, 'ProcessLabel', 'processLabel') === 'string'
      ? String(firstValue(inspect, 'ProcessLabel', 'processLabel'))
      : null,
  };
}

