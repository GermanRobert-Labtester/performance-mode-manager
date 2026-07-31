// Linux-v7 diagnostics orchestrator — developer-tools features.

import {
  countImplemented,
  LINUX_V7_FEATURES,
  getFeatureById,
  listBySubsystem,
  SUBSYSTEMS,
} from './feature-catalog.js';
import {
  collectCrossSubsystemV7Intelligence,
  explainV7Query,
} from './cross-subsystem-v7-intelligence.js';
import { MODULE_COLLECTORS as V7_COLLECTORS } from './module-collectors.js';
import { createVersionedLinuxService } from '../linux-deep/versioned-service.js';

export {
  countImplemented,
  LINUX_V7_FEATURES,
  getFeatureById,
  listBySubsystem,
  SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './cross-subsystem-v7-intelligence.js';

type V7SnapshotOptions = { readonly query?: string };

const developerToolsService = createVersionedLinuxService<V7SnapshotOptions>({
  collectors: V7_COLLECTORS,
  features: LINUX_V7_FEATURES,
  countImplemented,
  collectCross: collectCrossSubsystemV7Intelligence,
  explainQuery: explainV7Query,
});

/** Developer-tooling intelligence snapshot service (V7). */
export class LinuxV7Service extends developerToolsService.Service {
  // V7-specific alias kept for call-site clarity.
  async getDeveloperSnapshot(options: V7SnapshotOptions = {}) {
    return this.getSnapshot(options);
  }
}

export async function getLinuxV7Snapshot(options: V7SnapshotOptions = {}) {
  return developerToolsService.getSnapshot(options);
}

export function createLinuxV7Service(_options?: V7SnapshotOptions): LinuxV7Service {
  return new LinuxV7Service();
}

export default LinuxV7Service;
