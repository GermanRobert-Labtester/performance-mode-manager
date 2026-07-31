// mime-defaults intelligence — features 121–130.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectMimeDefaultsIntelligence() {
  try {
  const mime = await cmd('xdg-mime', ['query', 'default', 'text/plain'], 4_000);
  const whichMime = await cmd('which', ['xdg-mime'], 2_000);
  const update = await cmd('which', ['update-desktop-database'], 2_000);
  const desktop = await cmd('find', [process.env.HOME + '/.local/share/applications', '/usr/share/applications', '-name', '*.desktop'], 8_000);
  const files = (desktop ?? '').split('\n').filter(Boolean);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[121] = makeFeature(whichMime ? 'ok' : 'info',
    { textPlain: (mime ?? '').trim() },
    mime ? `Default application resolver: text/plain → ${mime.trim()}` : 'xdg-mime unavailable', []);
  features[122] = guidanceFeature('info', {}, 'MIME association conflict detector (guidance)', []);
  features[123] = makeFeature(update ? 'ok' : 'info',
    { updateDesktopDatabase: Boolean(update) },
    'MIME database refresh assistant readiness', []);
  features[124] = guidanceFeature('info', { tools: ['file', 'xdg-mime'] },
    'Unknown file-type analyzer — extension vs magic vs MIME', []);
  features[125] = guidanceFeature('info', {}, 'Per-desktop default comparator (GNOME/KDE/XFCE) (guidance)', []);
  features[126] = guidanceFeature('info', {}, 'Protocol handler manager — mailto/http/… (guidance)', []);
  features[127] = makeFeature(files.length ? 'ok' : 'info',
    { desktopEntries: files.length },
    files.length ? `Broken desktop entry scanner inventory: ${files.length} .desktop files` : 'No desktop entries found', []);
  features[128] = guidanceFeature('info', {}, 'Duplicate application entry cleaner (guidance)', []);
  features[129] = guidanceFeature('info', { path: '~/.config/mimeapps.list' },
    'Default application backup — export mimeapps.list (guidance)', []);
  features[130] = guidanceFeature('info', {}, 'File-opening trace — full handler chain (guidance)', []);
  return { available: Boolean(whichMime || files.length), features };
  } catch {
    return emptyCollector();
  }
}
