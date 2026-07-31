// clipboard intelligence — features 111–120.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectClipboardIntelligence() {
  try {
  const wl = await cmd('which', ['wl-paste'], 2_000);
  const xclip = await cmd('which', ['xclip'], 2_000);
  const xsel = await cmd('which', ['xsel'], 2_000);
  const clipman = await cmd('which', ['cliphist'], 2_000) || await cmd('which', ['copyq'], 2_000) || await cmd('which', ['clipman'], 2_000);
  let mime = null;
  if (wl) mime = await cmd('wl-paste', ['-l'], 3_000);
  else if (xclip) mime = await cmd('xclip', ['-selection', 'clipboard', '-t', 'TARGETS', '-o'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[111] = makeFeature(clipman ? 'ok' : 'info',
    { historyTool: Boolean(clipman) },
    clipman ? 'Clipboard history tool present — enable secret filtering' : 'No clipboard history tool detected',
    ['Exclude password managers / OTP patterns from history']);
  features[112] = makeFeature(mime ? 'ok' : 'info',
    { targets: (mime ?? '').slice(0, 800) },
    mime ? 'Clipboard format inspector — MIME targets listed' : 'Cannot list clipboard MIME targets', []);
  features[113] = guidanceFeature('info', {}, 'Clipboard ownership monitor — app serving clipboard (guidance)', []);
  features[114] = guidanceFeature('info', {}, 'Large clipboard warning — memory-heavy transfers (guidance)', []);
  features[115] = guidanceFeature('info', {}, 'Clipboard loop detector — sync tools re-copying (guidance)', []);
  features[116] = guidanceFeature('info', {}, 'Per-application clipboard rules (guidance)', []);
  features[117] = guidanceFeature('info', {}, 'Clipboard sanitizer — strip tracking params/metadata (guidance)', []);
  features[118] = guidanceFeature('info', {}, 'Clipboard expiration policies (guidance)', []);
  features[119] = makeFeature(wl || xclip || xsel ? 'ok' : 'info',
    { wayland: Boolean(wl), x11: Boolean(xclip || xsel) },
    'Primary selection controller inventory', []);
  features[120] = guidanceFeature('info', {}, 'Clipboard diagnostic recorder (guidance)', []);
  return { available: Boolean(wl || xclip || xsel || clipman), features };
  } catch {
    return emptyCollector();
  }
}
