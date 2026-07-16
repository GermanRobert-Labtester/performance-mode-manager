// Narrow pre-action snapshots for rollback and verification diff.

export async function capturePreActionSnapshot(spec, params, kernel) {
  const surface = spec?.surface ?? [];
  const snap = { capturedAt: Date.now(), values: {} };

  if (surface.includes('vm.swappiness') || params.key === 'swappiness') {
    snap.values['vm.swappiness'] = await safeReadSysctl(kernel, 'vm.swappiness');
    snap.values['psi.memory.avg10'] = await safeReadPsi(kernel, 'memory');
  }

  if (params.key) {
    const sysctlKey = params.key.includes('.') ? params.key : `vm.${params.key}`;
    snap.values[sysctlKey] = await safeReadSysctl(kernel, sysctlKey);
  }

  if (params.unit || params.name) {
    const unit = params.unit ?? `${params.name}.service`;
    snap.values[`service:${unit}`] = await safeServiceState(kernel, unit);
  }

  if (params.profileKey) {
    snap.values.profileKey = params.profileKey;
  }

  if (params.epp || params.value) {
    snap.values.epp = params.epp ?? params.value;
  }

  if (surface.includes('grub_cmdline')) {
    snap.values.grub = await safeReadFile(kernel, '/etc/default/grub');
    snap.values.boot_time_ms = await safeBootTime(kernel);
  }

  return snap;
}

async function safeReadSysctl(kernel, key) {
  try {
    return await kernel.readSysctl(key);
  } catch {
    return null;
  }
}

async function safeReadPsi(kernel, resource) {
  try {
    const raw = await kernel.readFile(`/proc/pressure/${resource}`);
    const m = /some avg10=([\d.]+)/.exec(raw);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

async function safeServiceState(kernel, unit) {
  try {
    const { stdout } = await kernel.runCommand('systemctl', ['is-active', unit]);
    return stdout.trim();
  } catch {
    return 'unknown';
  }
}

async function safeReadFile(kernel, path) {
  try {
    return await kernel.readFile(path);
  } catch {
    return null;
  }
}

async function safeBootTime(kernel) {
  try {
    const { stdout } = await kernel.runCommand('systemd-analyze', []);
    const m = /= ([\d.]+)s/.exec(stdout);
    return m ? Math.round(Number(m[1]) * 1000) : null;
  } catch {
    return null;
  }
}

export async function restoreFromPreSnapshot(preSnapshot, kernel, tunables = null) {
  if (!preSnapshot?.values) return { restored: [] };
  const restored = [];
  for (const [key, value] of Object.entries(preSnapshot.values)) {
    if (value == null) continue;
    if (key.startsWith('service:')) continue;
    if (key === 'profileKey' || key === 'epp' || key === 'boot_time_ms') continue;
    if (key === 'grub') {
      if (tunables?.writeGrub) await tunables.writeGrub(value);
      restored.push({ key, value });
      continue;
    }
    try {
      await kernel.writeSysctl(key, value);
      restored.push({ key, value });
    } catch {
      // best effort
    }
  }
  return { restored };
}

export default { capturePreActionSnapshot, restoreFromPreSnapshot };