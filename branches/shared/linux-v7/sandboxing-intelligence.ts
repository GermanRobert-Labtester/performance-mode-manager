// sandboxing intelligence — features 111–120.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectSandboxingIntelligence() {
  try {

  const tools: Record<string, boolean> = {};
  for (const b of ['bwrap','firejail','flatpak','flatseal','minijail0','distrobox']) tools[b] = Boolean(await cmd('which', [b], 1500));
  const flatpak = tools.flatpak ? await cmd('flatpak', ['list', '--app'], 6_000) : null;
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[111] = makeFeature(tools.bwrap ? 'ok' : 'info', { present: tools.bwrap }, tools.bwrap ? 'Bubblewrap Profile Builder ready' : 'bwrap missing', []);
  features[112] = makeFeature(tools.firejail ? 'ok' : 'info', { present: tools.firejail }, tools.firejail ? 'Firejail Profile Manager ready' : 'firejail missing', []);
  features[113] = guidanceFeature('info', { keys: ['ProtectSystem','PrivateTmp','NoNewPrivileges'] }, 'systemd Sandbox Editor (guidance)', []);
  features[114] = makeFeature(flatpak ? 'ok' : 'info', { apps: (flatpak ?? '').slice(0, 600) }, flatpak ? 'Flatpak Permission Inspector inventory' : 'flatpak missing', []);
  features[115] = makeFeature(tools.flatseal ? 'ok' : 'info', { present: tools.flatseal }, tools.flatseal ? 'Flatseal Launcher available' : 'flatseal missing', []);
  features[116] = guidanceFeature('info', {}, 'xdg-dbus-proxy Monitor (guidance)', []);
  features[117] = makeFeature(tools.minijail0 ? 'ok' : 'info', { present: tools.minijail0 }, 'Minijail Profile Generator inventory', []);
  features[118] = guidanceFeature('info', {}, 'chroot Environment Builder (guidance)', []);
  features[119] = guidanceFeature('info', {}, 'pivot_root Sandbox Tester (guidance)', []);
  features[120] = guidanceFeature('info', {}, 'Sandbox Escape Audit — writable host paths (guidance)', []);
  return { available: Object.values(tools).some(Boolean), features };
  } catch {
    return emptyCollector();
  }
}
