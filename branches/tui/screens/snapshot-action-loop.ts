// Shared interactive loop: load snapshot → print panels → dispatch action.
// Used by AMD and System Ops screens (and any similar telemetry screen).

export type SnapshotLoopHost = {
  running: boolean;
  theme: {
    bold: string;
    dim: string;
    reset: string;
    primary: string;
  };
  clear(): void;
  printHeader(): void;
  showLoading(message: string): void;
  clearLoading(): void;
  showError(message: string): void;
  ask(prompt: string): Promise<string>;
};

export type SnapshotLoopConfig<TCtx = unknown> = {
  title: string;
  subtitle: string;
  loadingLabel: string;
  errorLabel: string;
  fetchSnapshot: () => Promise<unknown>;
  printPanels: (theme: SnapshotLoopHost['theme'], snapshot: unknown) => TCtx;
  commands: string;
  handleAction: (host: SnapshotLoopHost, answer: string, ctx: TCtx) => Promise<void>;
};

export async function runSnapshotActionLoop<TCtx>(
  host: SnapshotLoopHost,
  config: SnapshotLoopConfig<TCtx>,
): Promise<void> {
  while (host.running) {
    host.clear();
    host.printHeader();
    const { bold, dim, reset } = host.theme;
    console.log(`${bold}${config.title}${reset}`);
    console.log(`${dim}${config.subtitle}${reset}\n`);
    host.showLoading(config.loadingLabel);

    let snapshot: unknown = null;
    try {
      snapshot = await config.fetchSnapshot();
      host.clearLoading();
    } catch (error: unknown) {
      host.clearLoading();
      const message = error instanceof Error ? error.message : String(error);
      host.showError(`${config.errorLabel}: ${message}`);
    }

    const ctx = config.printPanels(host.theme, snapshot);
    console.log(`\n${dim}${config.commands}${reset}`);
    const answer = (await host.ask(`${host.theme.primary}> ${reset}`)).toLowerCase();
    if (!host.running || answer === '') return;
    await config.handleAction(host, answer, ctx);
  }
}
