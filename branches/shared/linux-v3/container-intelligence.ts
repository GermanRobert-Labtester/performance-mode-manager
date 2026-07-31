// Container / session intelligence — features 21–38 (podman, buildah, skopeo, loginctl).
import os from 'os';
import { cmd, readSys, makeFeature, collectMerged } from './helpers.js';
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
export * from './container-pure.js';
import {
  inspectPodmanRuntime,
  inspectPodmanInventory,
  inspectPodmanRootless,
  inspectPodmanResources,
  inspectBuildahSkopeo,
  inspectOverlayAndNamespaces,
  inspectLoginctlSessions,
  inspectPodmanVolumesNetworks,
  inspectContainerSecurity,
  inspectContainerThrottle,
} from './container-collectors.js';
export {
  inspectPodmanRuntime,
  inspectPodmanInventory,
  inspectPodmanRootless,
  inspectPodmanResources,
  inspectBuildahSkopeo,
  inspectOverlayAndNamespaces,
  inspectLoginctlSessions,
  inspectPodmanVolumesNetworks,
  inspectContainerSecurity,
  inspectContainerThrottle,
} from './container-collectors.js';

export async function collectContainerIntelligence(): Promise<CollectorResult> {
  return collectMerged(
    inspectPodmanRuntime,
    inspectPodmanInventory,
    inspectPodmanRootless,
    inspectPodmanResources,
    inspectBuildahSkopeo,
    inspectOverlayAndNamespaces,
    inspectLoginctlSessions,
    inspectPodmanVolumesNetworks,
    inspectContainerSecurity,
    inspectContainerThrottle,
  );
}

