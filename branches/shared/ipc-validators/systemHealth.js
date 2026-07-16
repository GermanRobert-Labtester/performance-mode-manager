export function asJournalVacuumSize(value) {
  if (typeof value !== 'string' || !/^[\d.]+[KMGT]?$/i.test(value)) return null;
  return value;
}

export function asJournalMaxUse(value) {
  return asJournalVacuumSize(value);
}

export function asUsbSysfsPath(value) {
  if (typeof value !== 'string' || !/^\/sys\/bus\/usb\/devices\/[\w.-]+\/power\/control$/.test(value)) return null;
  return value;
}

export function asUsbDeviceId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{4}:[0-9a-f]{4}$/i.test(value)) return null;
  return value.toLowerCase();
}

export function asPackageCacheCategory(value) {
  const cats = new Set(['dnf', 'dnf-autoremove', 'flatpak-unused']);
  if (typeof value !== 'string' || !cats.has(value)) return null;
  return value;
}

export function asDnsDotProvider(value) {
  const providers = new Set(['cloudflare', 'quad9', 'google']);
  if (typeof value !== 'string' || !providers.has(value)) return null;
  return value;
}

export function asCoredumpConfPatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowed = ['ProcessSizeMax', 'ExternalSizeMax', 'MaxUse', 'KeepFree'];
  const patch = {};
  for (const key of allowed) {
    if (value[key] == null) continue;
    if (typeof value[key] !== 'string' || value[key].length > 32) return null;
    if (!/^[\w%.-]+$/.test(value[key])) return null;
    patch[key] = value[key];
  }
  return Object.keys(patch).length ? patch : null;
}

export function asMotdScript(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 16_384) return null;
  if (!value.trimStart().startsWith('#!/')) return null;
  if (/[\0]/.test(value)) return null;
  return value;
}

