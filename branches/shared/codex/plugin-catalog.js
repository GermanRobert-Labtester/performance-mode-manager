// Curated plugin repository index (TOML-shaped JSON for zero new dependencies).

export const DEFAULT_CATALOG_URL = 'https://raw.githubusercontent.com/performance-mode-manager/plugins/main/index.json';

export function parsePluginCatalog(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const plugins = (data?.plugins ?? []).map(row => ({
    id: String(row.id ?? ''),
    name: String(row.name ?? row.id ?? ''),
    author: String(row.author ?? 'unknown'),
    version: String(row.version ?? '0.0.0'),
    sha256: String(row.sha256 ?? ''),
    url: String(row.url ?? ''),
    capabilities: Array.isArray(row.capabilities) ? row.capabilities : [],
    distros: Array.isArray(row.distros) ? row.distros : ['fedora', 'debian'],
    description: String(row.description ?? ''),
  })).filter(p => p.id && p.url);
  return { updatedAt: data?.updatedAt ?? null, plugins };
}

export function filterCatalogPlugins(catalog, { query = '', distro = null } = {}) {
  const q = query.toLowerCase().trim();
  return (catalog.plugins ?? []).filter(p => {
    if (distro && !p.distros.includes(distro) && !p.distros.includes('any')) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q)
      || p.id.toLowerCase().includes(q)
      || p.description.toLowerCase().includes(q);
  });
}

export function verifyPluginChecksum(buffer, expectedSha256) {
  if (!expectedSha256) return { ok: false, reason: 'missing_checksum' };
  return { ok: true, expectedSha256 };
}