// Application architecture intelligence — features 1–20 (Part 1 Architecture).
// Wires to PluginHost, JsonDb, action log, undo, named profiles, headless API,
// a11y, notify, playbooks, session export, and conflict-detection hints.
import { mergeCollectorResults } from './helpers.js';
import type { CollectorResult } from './helpers.js';
export * from './architecture-pure.js';
import type { ArchitectureDeps } from './architecture-pure.js';
import {
  inspectPluginHost,
  inspectJsonDb,
  inspectActionLogUndo,
  inspectProfilesAndConflicts,
  inspectHeadlessAndRegistry,
  inspectA11yNotifyPlaybooks,
  inspectSessionExportRollback,
  synthesizeArchitectureRisk,
} from './architecture-collectors.js';
export {
  probeHeadlessSocket,
  inspectPluginHost,
  inspectJsonDb,
  inspectActionLogUndo,
  inspectProfilesAndConflicts,
  inspectHeadlessAndRegistry,
  inspectA11yNotifyPlaybooks,
  inspectSessionExportRollback,
  synthesizeArchitectureRisk,
} from './architecture-collectors.js';

export async function collectArchitectureIntelligence(
  deps: ArchitectureDeps = {},
): Promise<CollectorResult> {
  const parts = await Promise.all([
    inspectPluginHost(deps),
    inspectJsonDb(deps),
    inspectActionLogUndo(deps),
    inspectProfilesAndConflicts(),
    inspectHeadlessAndRegistry(),
    inspectA11yNotifyPlaybooks(),
    inspectSessionExportRollback(deps),
  ]);
  const synthesis = await synthesizeArchitectureRisk({ ...deps, parts });
  return mergeCollectorResults(...parts, synthesis);
}
