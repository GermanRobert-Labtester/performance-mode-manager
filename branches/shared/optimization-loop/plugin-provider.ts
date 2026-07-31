// Plugin / provider architecture — Intel, AMD, NVIDIA, laptop, filesystem, distro modules.

import { parsePluginCatalog, filterCatalogPlugins } from '../codex/plugin-catalog.js';
import type { CatalogInput, HardwareProfile } from './contracts.js';

export interface OptimizationProvider {
  readonly id: string;
  readonly vendor: string;
  readonly capabilities: readonly string[];
  readonly distros: readonly string[];
}

export const BUILTIN_PROVIDERS: readonly OptimizationProvider[] = Object.freeze([
  { id: 'provider.intel', vendor: 'intel', capabilities: ['epp', 'cpufreq', 'igpu'], distros: ['fedora', 'debian', 'any'] },
  { id: 'provider.amd', vendor: 'amd', capabilities: ['ryzenadj', 'amdgpu-dpm', 'cpufreq'], distros: ['fedora', 'debian', 'any'] },
  { id: 'provider.nvidia', vendor: 'nvidia', capabilities: ['persistence', 'power-limit'], distros: ['fedora', 'debian', 'any'] },
  { id: 'provider.laptop', vendor: 'any', capabilities: ['battery-threshold', 'thermal-budget'], distros: ['any'] },
  { id: 'provider.filesystem', vendor: 'any', capabilities: ['io-scheduler', 'readahead'], distros: ['any'] },
  { id: 'provider.distro.fedora', vendor: 'any', capabilities: ['dnf', 'dracut', 'selinux'], distros: ['fedora'] },
]);

export function resolveProviders({
  hardware = {},
  distro = null,
}: {
  readonly hardware?: HardwareProfile;
  readonly distro?: string | null;
} = {}): OptimizationProvider[] {
  const cpu = hardware.cpuVendor ?? 'unknown';
  const gpu = hardware.gpuVendor ?? null;
  const active = [];
  for (const provider of BUILTIN_PROVIDERS) {
    if (provider.vendor !== 'any' && provider.vendor !== cpu && provider.vendor !== gpu) continue;
    if (distro && provider.distros && !provider.distros.includes('any') && !provider.distros.includes(distro)) continue;
    active.push(provider);
  }
  return active;
}

export function mergeCatalogProviders(
  catalogJson: CatalogInput,
  { query = '', distro = null }: { readonly query?: string; readonly distro?: string | null } = {},
) {
  const catalog = parsePluginCatalog(catalogJson);
  const plugins = filterCatalogPlugins(catalog, { query, distro });
  return {
    builtin: BUILTIN_PROVIDERS,
    remote: plugins,
    total: BUILTIN_PROVIDERS.length + plugins.length,
  };
}
