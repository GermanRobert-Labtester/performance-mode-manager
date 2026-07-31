// Shared render loop for linux-v* / linux-deep diagnostic screens.
// Each screen only supplies title text, snapshot fetch, and which blocks to show.

export type ThemeColors = {
  bold: string;
  dim: string;
  reset: string;
  warning: string;
  danger: string;
  success: string;
};

export type FeatureRow = {
  id?: number | string;
  status?: string;
  narrative?: string;
  recommendations?: string[];
  data?: { summary?: string };
};

export type SnapshotShape = {
  catalog?: { implemented?: number; total?: number };
  features?: Record<string | number, FeatureRow>;
  crossSubsystem?: {
    health?: { score?: number; level?: string };
    features?: Record<string | number, FeatureRow>;
    [key: string]: unknown;
  };
};

export type LinuxScreenHost = {
  running: boolean;
  theme: ThemeColors;
  clear(): void;
  printHeader(): void;
  showLoading(message: string): void;
  clearLoading(): void;
  showError(message: string): void;
  ask(prompt: string): Promise<string>;
};

export type LinuxScreenConfig = {
  title: string;
  subtitle: string;
  loadingLabel: string;
  errorLabel: string;
  defaultTotal: number;
  fetchSnapshot: () => Promise<SnapshotShape | null>;
  subsystems: readonly string[];
  listBySubsystem: (sub: string) => ReadonlyArray<{ id: number | string }>;
  subsystemLimit?: number;
  rowLimit?: number;
  /** cross-subsystem narrative keys to print under health */
  crossKeys?: readonly string[];
  /** optional feature id for a highlighted risk/summary block */
  riskFeatureId?: number;
  /** optional feature id whose narrative is printed as a trend line */
  trendFeatureId?: number;
  /** optional feature id whose data.summary is printed as NL summary */
  explainFeatureId?: number;
  /** include feature id in warning rows (v4/v5 style) */
  includeIdsInRows?: boolean;
  /** append health level in parentheses */
  showHealthLevel?: boolean;
};

function statusColor(
  status: string | undefined,
  theme: ThemeColors,
  fallback: string,
): string {
  if (status === 'error' || status === 'critical') return theme.danger;
  if (status === 'warning') return theme.warning;
  return fallback;
}

function healthColor(level: string | undefined, theme: ThemeColors): string {
  if (level === 'critical') return theme.danger;
  if (level === 'warning') return theme.warning;
  return theme.success;
}

function printCatalog(snap: SnapshotShape | null, theme: ThemeColors, defaultTotal: number): void {
  const { bold, reset } = theme;
  const cat = snap?.catalog ?? {};
  console.log(`${bold}Catalog${reset}: ${cat.implemented ?? '?'}/${cat.total ?? defaultTotal} collectors wired`);
}

function printHealth(snap: SnapshotShape | null, theme: ThemeColors, showLevel: boolean): void {
  const { bold, reset } = theme;
  const health = snap?.crossSubsystem?.health;
  if (health?.score == null) return;
  const color = healthColor(health.level, theme);
  const suffix = showLevel ? ` (${health.level})` : '';
  console.log(`\n${bold}Cross-subsystem health${reset}`);
  console.log(`  ${color}Score ${health.score}/100${suffix}${reset}`);
}

function printCrossBlocks(
  snap: SnapshotShape | null,
  theme: ThemeColors,
  keys: readonly string[],
): void {
  const { dim, reset } = theme;
  for (const key of keys) {
    const block = snap?.crossSubsystem?.[key] as { narrative?: string; status?: string } | undefined;
    if (!block?.narrative) continue;
    const color = statusColor(block.status, theme, dim);
    console.log(`  ${color}${key}: ${block.narrative.slice(0, 90)}${reset}`);
  }
}

function warningRows(
  snap: SnapshotShape | null,
  listBySubsystem: LinuxScreenConfig['listBySubsystem'],
  sub: string,
  includeIds: boolean,
): FeatureRow[] {
  return listBySubsystem(sub)
    .map((f) => {
      if (includeIds) return { id: f.id, ...(snap?.features?.[f.id] ?? {}) };
      return snap?.features?.[f.id];
    })
    .filter((f): f is FeatureRow => Boolean(f && (f.status === 'warning' || f.status === 'error')));
}

function printSubsystemWarnings(
  snap: SnapshotShape | null,
  theme: ThemeColors,
  config: Pick<LinuxScreenConfig, 'subsystems' | 'listBySubsystem' | 'subsystemLimit' | 'rowLimit' | 'includeIdsInRows'>,
): void {
  const { bold, warning, danger, reset } = theme;
  const limit = config.subsystemLimit ?? 8;
  const rowLimit = config.rowLimit ?? 3;
  const includeIds = config.includeIdsInRows ?? false;

  for (const sub of config.subsystems.slice(0, limit)) {
    const rows = warningRows(snap, config.listBySubsystem, sub, includeIds);
    if (!rows.length) continue;
    console.log(`\n${bold}${sub}${reset}`);
    for (const row of rows.slice(0, rowLimit)) {
      const color = row.status === 'error' ? danger : warning;
      console.log(`  ${color}#${row.id ?? '?'} ${row.narrative?.slice(0, 72) ?? '—'}${reset}`);
    }
  }
}

function printRisk(snap: SnapshotShape | null, theme: ThemeColors, featureId: number): void {
  const { bold, dim, reset, danger, warning, success } = theme;
  const risk = snap?.features?.[featureId] ?? snap?.crossSubsystem?.features?.[featureId];
  if (!risk) return;
  const color = statusColor(risk.status, theme, success);
  console.log(`\n${bold}System risk${reset}`);
  console.log(`  ${color}${risk.narrative ?? '—'}${reset}`);
  for (const rec of (risk.recommendations ?? []).slice(0, 3)) {
    console.log(`  ${dim}→ ${rec}${reset}`);
  }
}

function printTrend(snap: SnapshotShape | null, theme: ThemeColors, featureId: number): void {
  const { bold, dim, reset } = theme;
  const trend = snap?.features?.[featureId]?.narrative;
  if (!trend) return;
  console.log(`\n${bold}Trend analyst${reset}`);
  console.log(`  ${dim}${trend.slice(0, 120)}${reset}`);
}

function printExplain(snap: SnapshotShape | null, theme: ThemeColors, featureId: number): void {
  const { bold, dim, reset } = theme;
  const explain = snap?.features?.[featureId]?.data?.summary;
  if (!explain) return;
  console.log(`\n${bold}NL summary${reset}`);
  console.log(`  ${dim}${explain.slice(0, 120)}${reset}`);
}

async function loadSnapshot(
  host: LinuxScreenHost,
  config: LinuxScreenConfig,
): Promise<SnapshotShape | null> {
  host.showLoading(config.loadingLabel);
  try {
    const snap = await config.fetchSnapshot();
    host.clearLoading();
    return snap;
  } catch (error: unknown) {
    host.clearLoading();
    const message = error instanceof Error ? error.message : String(error);
    host.showError(`${config.errorLabel}: ${message}`);
    return null;
  }
}

function renderSnapshot(snap: SnapshotShape | null, theme: ThemeColors, config: LinuxScreenConfig): void {
  printCatalog(snap, theme, config.defaultTotal);
  printHealth(snap, theme, config.showHealthLevel !== false);

  if (config.riskFeatureId != null) {
    printRisk(snap, theme, config.riskFeatureId);
  }
  if (config.crossKeys?.length) {
    printCrossBlocks(snap, theme, config.crossKeys);
  }

  printSubsystemWarnings(snap, theme, config);

  if (config.trendFeatureId != null) {
    printTrend(snap, theme, config.trendFeatureId);
  }
  if (config.explainFeatureId != null) {
    printExplain(snap, theme, config.explainFeatureId);
  }
}

/**
 * Interactive refresh loop shared by all linux diagnostic screens.
 */
export async function runLinuxSnapshotScreen(
  host: LinuxScreenHost,
  config: LinuxScreenConfig,
): Promise<void> {
  while (host.running) {
    host.clear();
    host.printHeader();
    const theme = host.theme;
    const { bold, dim, reset } = theme;
    console.log(`${bold}${config.title}${reset}`);
    console.log(`${dim}${config.subtitle}${reset}\n`);

    const snap = await loadSnapshot(host, config);
    renderSnapshot(snap, theme, config);

    console.log(`\n${dim}[r] refresh  [q] back${reset}`);
    const choice = await host.ask('Choice: ');
    if (choice === 'q' || choice === 'esc') return;
  }
}

export default { runLinuxSnapshotScreen };
