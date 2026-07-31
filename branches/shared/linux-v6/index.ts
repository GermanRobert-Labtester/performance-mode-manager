// Linux-v6 diagnostics orchestrator — desktop/peripheral features.

import {
  countImplemented, LINUX_V6_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from './feature-catalog.js';
import { collectCrossSubsystemV6Intelligence, explainV6Query } from './cross-subsystem-v6-intelligence.js';
import { MODULE_COLLECTORS } from './module-collectors.js';
import { createVersionedLinuxService } from '../linux-deep/versioned-service.js';

export {
  countImplemented, LINUX_V6_FEATURES, getFeatureById, listBySubsystem, SUBSYSTEMS,
};
export * from './helpers.js';
export * from './feature-catalog.js';
export * from './cross-subsystem-v6-intelligence.js';

const v6 = createVersionedLinuxService<{ readonly query?: string }>({
  collectors: MODULE_COLLECTORS,
  features: LINUX_V6_FEATURES,
  countImplemented,
  collectCross: collectCrossSubsystemV6Intelligence,
  explainQuery: explainV6Query,
});

/** Desktop/peripheral intelligence snapshot service (V6). */
export class LinuxV6Service extends v6.Service {}

export const getLinuxV6Snapshot = (options: { readonly query?: string } = {}) =>
  v6.getSnapshot(options);

export const createLinuxV6Service = () => v6.createService();

export default LinuxV6Service;
