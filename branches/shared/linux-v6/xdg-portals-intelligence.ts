// xdg-portals intelligence — features 101–110.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectXdgPortalsIntelligence() {
  try {
  const portal = await cmd('busctl', ['status', 'org.freedesktop.portal.Desktop'], 4_000);
  const list = await cmd('busctl', ['tree', 'org.freedesktop.portal.Desktop'], 5_000);
  const units = await cmd('systemctl', ['--user', 'list-units', '*portal*', '--no-legend'], 5_000);
  const flatpak = await cmd('which', ['flatpak'], 2_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[101] = makeFeature(portal || units ? 'ok' : 'info',
    { status: (portal ?? '').slice(0, 400), units: (units ?? '').slice(0, 600) },
    portal || units ? 'Portal backend inspector: desktop portal on bus' : 'xdg-desktop-portal not detected', []);
  features[102] = guidanceFeature('info', {}, 'Portal request timeline — file/camera/screen/notify (guidance)', []);
  features[103] = guidanceFeature('info', { paths: ['~/.local/share/flatpak/db', 'document portal'] },
    'Portal permission reset tool (guidance)', []);
  features[104] = guidanceFeature('info', {}, 'Screen-capture portal tester (guidance)', []);
  features[105] = guidanceFeature('info', {}, 'File-chooser portal debugger (guidance)', []);
  features[106] = makeFeature((units ?? '').split('\n').filter(l => /portal/i.test(l)).length > 4 ? 'warning' : 'ok',
    { units: (units ?? '').slice(0, 800) },
    'Portal backend conflict detector sample', []);
  features[107] = makeFeature(flatpak ? 'ok' : 'info',
    { flatpak: Boolean(flatpak) }, 'Application portal compatibility score scaffold', []);
  features[108] = guidanceFeature('info', {}, 'Background portal manager — silent background apps (guidance)', []);
  features[109] = guidanceFeature('info', {}, 'OpenURI portal tester (guidance)', []);
  features[110] = makeFeature(portal || list ? 'ok' : 'info',
    { tree: (list ?? '').slice(0, 800) }, 'Portal diagnostic export scaffold', []);
  return { available: Boolean(portal || units), features };
  } catch {
    return emptyCollector();
  }
}
