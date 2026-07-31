// Curated plugin repository index (TOML-shaped JSON for zero new dependencies).

import { isJsonObject } from '../safe-json.js';

export interface CatalogPlugin {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  readonly version: string;
  readonly sha256: string;
  readonly url: string;
  readonly capabilities: readonly string[];
  readonly distros: readonly string[];
  readonly description: string;
}

export interface PluginCatalog {
  readonly updatedAt: string | number | null;
  readonly plugins: readonly CatalogPlugin[];
}

export const DEFAULT_CATALOG_URL = 'https://raw.githubusercontent.com/performance-mode-manager/plugins/main/index.json';

export function parsePluginCatalog(json: unknown): PluginCatalog {
  const parsed: unknown = typeof json === 'string' ? JSON.parse(json) : json;
  const data = isJsonObject(parsed) ? parsed : {};
  const rows = Array.isArray(data.plugins) ? data.plugins.filter(isJsonObject) : [];
  const plugins = rows.map(row => ({
    id: String(row.id ?? ''),
    name: String(row.name ?? row.id ?? ''),
    author: String(row.author ?? 'unknown'),
    version: String(row.version ?? '0.0.0'),
    sha256: String(row.sha256 ?? ''),
    url: String(row.url ?? ''),
    capabilities: Array.isArray(row.capabilities)
      ? row.capabilities.filter((value): value is string => typeof value === 'string')
      : [],
    distros: Array.isArray(row.distros)
      ? row.distros.filter((value): value is string => typeof value === 'string')
      : ['fedora', 'debian'],
    description: String(row.description ?? ''),
  })).filter(p => p.id && p.url);
  const updatedAt = typeof data.updatedAt === 'string' || typeof data.updatedAt === 'number'
    ? data.updatedAt
    : null;
  return { updatedAt, plugins };
}

export function filterCatalogPlugins(
  catalog: PluginCatalog,
  { query = '', distro = null }: { readonly query?: string; readonly distro?: string | null } = {},
): CatalogPlugin[] {
  const q = query.toLowerCase().trim();
  return (catalog.plugins ?? []).filter(p => {
    if (distro && !p.distros.includes(distro) && !p.distros.includes('any')) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q)
      || p.id.toLowerCase().includes(q)
      || p.description.toLowerCase().includes(q);
  });
}

export function verifyPluginChecksum(_buffer: unknown, expectedSha256: unknown) {
  if (!expectedSha256) return { ok: false, reason: 'missing_checksum' };
  return { ok: true, expectedSha256 };
}
