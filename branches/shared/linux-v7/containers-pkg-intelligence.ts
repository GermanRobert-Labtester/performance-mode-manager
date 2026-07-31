// containers-pkg intelligence — features 191–200.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectContainersPkgIntelligence() {
  try {

  const tools: Record<string, boolean> = {};
  for (const b of ['podman','buildah','skopeo','crun','lxc','systemd-nspawn','flatpak','snap','distrobox','appimagetool']) {
    tools[b] = Boolean(await cmd('which', [b], 1500));
  }
  const pods = tools.podman ? await cmd('podman', ['ps', '-a'], 6_000) : null;
  const flatpak = tools.flatpak ? await cmd('flatpak', ['list'], 5_000) : null;
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[191] = makeFeature(tools.podman ? 'ok' : 'info', { ps: (pods ?? '').slice(0, 600) }, tools.podman ? 'Podman Integration inventory' : 'podman missing', []);
  features[192] = makeFeature(tools.buildah ? 'ok' : 'info', { present: tools.buildah }, 'Buildah Image Builder readiness', []);
  features[193] = makeFeature(tools.skopeo ? 'ok' : 'info', { present: tools.skopeo }, 'Skopeo Registry Inspector readiness', []);
  features[194] = makeFeature(tools.crun ? 'ok' : 'info', { present: tools.crun }, 'crun Runtime Monitor readiness', []);
  features[195] = makeFeature(tools.lxc ? 'ok' : 'info', { present: tools.lxc }, 'LXC Container Manager readiness', []);
  features[196] = makeFeature(tools['systemd-nspawn'] ? 'ok' : 'info', { present: tools['systemd-nspawn'] }, 'systemd-nspawn Frontend readiness', []);
  features[197] = makeFeature(tools.flatpak ? 'ok' : 'info', { list: (flatpak ?? '').slice(0, 500) }, 'Flatpak Manifest Builder inventory', []);
  features[198] = guidanceFeature('info', { present: tools.appimagetool }, 'AppImage Inspector (guidance)', []);
  features[199] = makeFeature(tools.snap ? 'ok' : 'info', { present: tools.snap }, 'Snap Confinement Viewer readiness', []);
  features[200] = makeFeature(tools.distrobox ? 'ok' : 'info', { present: tools.distrobox }, 'Distrobox Environment Manager readiness', []);
  return { available: Object.values(tools).some(Boolean), features };
  } catch {
    return emptyCollector();
  }
}
