// Tail sections for System Ops panels (kernel / desktop / boot / kconfig).
type Theme = { bold: string; dim: string; reset: string; warning: string };

export function printSystemOpsTail(theme: Theme, snapshot: Record<string, unknown> | null): void {
  const { bold, reset } = theme;
  const backend = snapshot?.bootBackend as { backend?: string; distroFamily?: string } | undefined;
  console.log(`\n${bold}Kernel params${reset} · ${backend?.backend ?? '—'} (${backend?.distroFamily ?? ''})`);
  for (const p of ((snapshot?.kernelParams as Array<{
    key: string; category?: string; source?: string;
  }> | undefined) ?? []).slice(0, 6)) {
    console.log(`  ${p.key.padEnd(36)} ${p.category} · ${p.source}`);
  }

  const desktop = snapshot?.desktop as {
    autostart?: { enabledCount?: number }; wayland?: { sessionType?: string }; flatpak?: { count?: number };
  } | undefined;
  console.log(`\n${bold}Desktop${reset}`);
  console.log(`  autostart ${desktop?.autostart?.enabledCount ?? 0} · ${desktop?.wayland?.sessionType ?? ''} · flatpak ${desktop?.flatpak?.count ?? 0}`);

  const boot = snapshot?.bootOptimization as {
    omitModules?: unknown[]; estimatedInitrdSavingsSec?: number;
    initrd?: { sizeMb?: number }; microcode?: { ok?: boolean };
    hostonly?: { recommendation?: string };
    compressionPareto?: { recommended?: { label?: string } };
  } | undefined;
  console.log(`\n${bold}Boot / initramfs${reset}`);
  console.log(`  omit ${boot?.omitModules?.length ?? 0} modules · est −${boot?.estimatedInitrdSavingsSec?.toFixed?.(1) ?? '—'}s`);
  console.log(`  initrd ${boot?.initrd?.sizeMb?.toFixed?.(1) ?? '—'} MiB · microcode ${boot?.microcode?.ok ? 'ok' : 'check'}`);
  console.log(`  hostonly: ${boot?.hostonly?.recommendation ?? '—'}`);
  console.log(`  compression: ${boot?.compressionPareto?.recommended?.label ?? '—'}`);

  const kTune = snapshot?.kernelTuning as {
    config?: { preemption?: { id?: string }; recommended?: { id?: string } };
    schedulers?: Array<{ key: string; current?: string }>;
    kconfigTune?: { plan?: { next?: { key?: string } } };
  } | undefined;
  console.log(`\n${bold}Kernel tuning${reset}`);
  console.log(`  preempt ${kTune?.config?.preemption?.id ?? '—'} → recommend ${kTune?.config?.recommended?.id ?? '—'}`);
  for (const s of (kTune?.schedulers ?? []).slice(0, 4)) {
    console.log(`  ${s.key.padEnd(30)} ${s.current ?? '—'}`);
  }
  console.log(`  kconfig next ${kTune?.kconfigTune?.plan?.next?.key ?? '—'}`);
}
