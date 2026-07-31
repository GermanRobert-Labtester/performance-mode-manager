// Render panels for the AMD screen.

type Theme = { bold: string; dim: string; reset: string; warning: string };

export function printAmdSnapshot(theme: Theme, snapshot: Record<string, unknown> | null): {
  scenario: { profileId?: string; reason?: string; profile?: { label?: string } } | null;
  gpu: Array<{ card?: string; vbios?: string; busyPercent?: number; powerW?: number; edgeTempC?: number | { toFixed?: (n: number) => string }; dpmLevel?: string }>;
} {
  const { bold, dim, reset, warning } = theme;
  const hw = (snapshot?.hardware ?? {}) as { modelName?: string; family?: string; apu?: boolean };
  console.log(`${bold}Hardware${reset}`);
  console.log(`  ${hw.modelName ?? '—'} · ${hw.family ?? '—'}${hw.apu ? ' APU' : ''}`);

  const r = snapshot?.ryzenadj as {
    available?: boolean;
    info?: { rawAvailable?: boolean; stapmValueMw?: number; stapmLimitMw?: number; tctlValueC?: number; tctlLimitC?: number };
  } | undefined;
  console.log(`\n${bold}RyzenAdj${reset}`);
  if (!r?.available) {
    console.log(`  ${dim}ryzenadj not installed (sudo dnf install ryzenadj)${reset}`);
  } else if (r.info?.rawAvailable) {
    const i = r.info;
    console.log(`  STAPM ${i.stapmValueMw ?? '—'}/${i.stapmLimitMw ?? '—'} mW · tCTL ${i.tctlValueC ?? '—'}/${i.tctlLimitC ?? '—'}°C`);
  }

  const scenario = (snapshot?.scenario ?? null) as {
    profileId?: string; reason?: string; profile?: { label?: string };
  } | null;
  if (scenario) {
    console.log(`\n${bold}Scenario${reset}`);
    console.log(`  ${scenario.reason} → ${scenario.profile?.label ?? scenario.profileId}`);
  }

  const pstate = snapshot?.pstate as { status?: string; bootParam?: string } | undefined;
  console.log(`\n${bold}AMD P-State${reset}`);
  console.log(`  status ${pstate?.status ?? '—'} · boot param ${pstate?.bootParam ?? '—'}`);

  const gpu = ((snapshot?.gpu as { devices?: unknown[] } | undefined)?.devices ?? []) as Array<{
    card?: string; vbios?: string; busyPercent?: number; powerW?: number; edgeTempC?: { toFixed?: (n: number) => string }; dpmLevel?: string;
  }>;
  if (gpu.length) {
    console.log(`\n${bold}AMDGPU${reset}`);
    gpu.forEach(dev => {
      console.log(
        `  ${dev.card} ${dev.vbios ?? ''} · ${dev.busyPercent ?? '—'}% · ` +
        `${dev.powerW != null ? `${dev.powerW.toFixed(1)}W` : '—'} · ` +
        `edge ${dev.edgeTempC?.toFixed?.(0) ?? '—'}°C · DPM ${dev.dpmLevel ?? '—'}`,
      );
    });
  }

  const fw = snapshot?.firmware as { rebootRecommended?: boolean } | undefined;
  if (fw?.rebootRecommended) {
    console.log(`\n${warning}⚠ linux-firmware update may need reboot to load new amdgpu blobs${reset}`);
  }

  const rocm = snapshot?.rocm as { available?: boolean; parsed?: { gpuUsePct?: number; powerW?: number; vramPct?: number } } | undefined;
  if (rocm?.available && rocm.parsed) {
    console.log(`\n${bold}ROCm${reset}`);
    console.log(`  GPU ${rocm.parsed.gpuUsePct ?? '—'}% · ${rocm.parsed.powerW ?? '—'} W · VRAM ${rocm.parsed.vramPct ?? '—'}%`);
  }

  const agesa = snapshot?.agesa as { version?: string; source?: string; issues?: Array<{ note?: string }> } | undefined;
  console.log(`\n${bold}AGESA / BIOS${reset}`);
  console.log(`  ${agesa?.version ?? '—'} (${agesa?.source ?? '—'})`);
  for (const issue of (agesa?.issues ?? []).slice(0, 2)) {
    console.log(`  ${dim}note:${reset} ${issue.note}`);
  }

  const ifab = snapshot?.infinityFabric as { infinityFabricMhz?: number; memoryClockMhz?: number } | undefined;
  if (ifab?.infinityFabricMhz != null || ifab?.memoryClockMhz != null) {
    console.log(`\n${bold}Infinity Fabric${reset}`);
    console.log(`  IF ${ifab.infinityFabricMhz ?? '—'} MHz · MEM ${ifab.memoryClockMhz ?? '—'} MHz`);
  }

  return { scenario, gpu };
}
