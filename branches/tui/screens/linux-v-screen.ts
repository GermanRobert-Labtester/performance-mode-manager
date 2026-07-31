// Factory for linux-v5/v6/v7 screens — shared defaults, unique copy only in callers.
import {
  runLinuxSnapshotScreen,
  type LinuxScreenHost,
  type SnapshotShape,
} from './linux-snapshot-screen.js';

export type LinuxVScreenSpec = {
  title: string;
  subtitle: string;
  /** e.g. "v5" → loading "Sampling linux-v5", error "Linux V5 unavailable" */
  versionTag: string;
  defaultTotal: number;
  fetchSnapshot: () => Promise<SnapshotShape | null>;
  subsystems: readonly string[];
  listBySubsystem: (sub: string) => ReadonlyArray<{ id: number | string }>;
  subsystemLimit: number;
  crossKeys: readonly string[];
};

export async function runLinuxVScreen(
  host: LinuxScreenHost,
  spec: LinuxVScreenSpec,
): Promise<void> {
  const tag = spec.versionTag;
  await runLinuxSnapshotScreen(host, {
    title: spec.title,
    subtitle: spec.subtitle,
    loadingLabel: `Sampling linux-${tag}`,
    errorLabel: `Linux ${tag.toUpperCase()} unavailable`,
    defaultTotal: spec.defaultTotal,
    fetchSnapshot: spec.fetchSnapshot,
    subsystems: spec.subsystems,
    listBySubsystem: spec.listBySubsystem,
    subsystemLimit: spec.subsystemLimit,
    rowLimit: 3,
    crossKeys: spec.crossKeys,
    includeIdsInRows: true,
    showHealthLevel: true,
  });
}
