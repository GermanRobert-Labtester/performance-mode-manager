// Body sections for Firmware snapshot panels.
type Theme = { bold: string; dim: string; reset: string; warning: string };

type UpdateRow = {
  id?: string;
  updateName?: string;
  name?: string;
  updateVersion?: string;
  policy?: { action?: string };
};

export function printFwupdDevices(theme: Theme, snapshot: Record<string, unknown> | null): UpdateRow[] {
  const { bold, reset } = theme;
  const timer = (snapshot?.fwupd as { refreshTimer?: { enabled?: boolean } } | undefined)?.refreshTimer;
  console.log(`${bold}fwupd${reset}`);
  console.log(`  refresh.timer: ${timer?.enabled ? 'enabled' : 'disabled'}`);
  const devices = ((snapshot?.devices as Array<{
    updatable?: boolean; internal?: boolean; name: string; version?: string; category?: string;
  }> | undefined) ?? [])
    .filter(d => d.updatable || d.internal)
    .slice(0, 10);
  for (const dev of devices) {
    console.log(`  ${dev.name.substring(0, 28).padEnd(28)} ${dev.version ?? '—'} [${dev.category}]`);
  }

  const updates = ((snapshot?.fwupd as { updates?: unknown[] } | undefined)?.updates ?? []) as UpdateRow[];
  if (updates.length) {
    console.log(`\n${bold}Updates${reset}`);
    updates.forEach((up, idx) => {
      console.log(`  ${idx + 1}. ${up.updateName ?? up.name} → ${up.updateVersion ?? '—'} [${up.policy?.action ?? 'notify'}]`);
    });
  }
  return updates;
}

export function printPoliciesOemNvidia(theme: Theme, snapshot: Record<string, unknown> | null): void {
  const { bold, reset } = theme;
  const policies = snapshot?.policies as Record<string, string> | undefined;
  if (policies && Object.keys(policies).length) {
    console.log(`\n${bold}Policies${reset}`);
    for (const [cat, action] of Object.entries(policies).slice(0, 8)) {
      console.log(`  ${cat.padEnd(16)} ${action}`);
    }
  }

  const oem = snapshot?.oem as {
    dmi?: { sys_vendor?: string; product_name?: string };
    lvfsBiosVersion?: string;
    channel?: { supportUrl?: string };
  } | undefined;
  console.log(`\n${bold}OEM${reset}`);
  console.log(`  ${oem?.dmi?.sys_vendor ?? '—'} ${oem?.dmi?.product_name ?? ''} · BIOS ${oem?.lvfsBiosVersion ?? '—'}`);
  if (oem?.channel?.supportUrl) console.log(`  ${oem.channel.supportUrl}`);

  const nvidia = snapshot?.nvidia as { available?: boolean; gsp?: { gspVersion?: string }; vbios?: string } | undefined;
  if (nvidia?.available) {
    console.log(`\n${bold}NVIDIA${reset}`);
    console.log(`  GSP ${nvidia.gsp?.gspVersion ?? '—'} · VBIOS ${nvidia.vbios ?? '—'}`);
  }
}

export function printDockValidationStaging(theme: Theme, snapshot: Record<string, unknown> | null): void {
  const { bold, reset } = theme;
  const dockPeriph = (snapshot?.dockPeripheral ?? {}) as {
    dock?: Array<{ name: string; version?: string; category?: string }>;
    peripheral?: Array<{ name: string; version?: string; category?: string }>;
  };
  const dockCount = (dockPeriph.dock ?? []).length + (dockPeriph.peripheral ?? []).length;
  if (dockCount) {
    console.log(`\n${bold}Dock / peripherals${reset}`);
    for (const d of [...(dockPeriph.dock ?? []), ...(dockPeriph.peripheral ?? [])].slice(0, 5)) {
      console.log(`  ${d.name.substring(0, 28).padEnd(28)} ${d.version ?? '—'} [${d.category}]`);
    }
  }

  const validation = snapshot?.validation as { available?: boolean; regressions?: unknown[] } | undefined;
  if (validation?.available) {
    console.log(`\n${bold}Validation${reset}`);
    console.log(`  regressions ${validation.regressions?.length ?? 0}`);
  }

  const staging = ((snapshot?.staging as { queue?: Array<{
    name: string; category?: string; schedule?: { ok?: boolean; reasons?: string[] };
  }> } | undefined)?.queue ?? []);
  if (staging.length) {
    console.log(`\n${bold}Staged${reset} (${staging.length})`);
    staging.slice(0, 5).forEach(s => {
      const ok = s.schedule?.ok ? 'ready' : (s.schedule?.reasons?.[0] ?? 'blocked');
      console.log(`  ${s.name.substring(0, 24).padEnd(24)} [${s.category}] ${ok}`);
    });
  }
}
