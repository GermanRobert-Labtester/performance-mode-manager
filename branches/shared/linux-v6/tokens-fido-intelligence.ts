// tokens-fido intelligence — features 151–160.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectTokensFidoIntelligence() {
  try {
  const fido = await cmd('which', ['fido2-token'], 2_000);
  const fidoList = fido ? await cmd('fido2-token', ['-L'], 5_000) : null;
  const pcsc = await cmd('which', ['pcsc_scan'], 2_000);
  const pcscd = await cmd('systemctl', ['is-active', 'pcscd'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[151] = makeFeature(fidoList || pcsc ? 'ok' : 'info',
    { fido: (fidoList ?? '').slice(0, 600), pcscd: (pcscd ?? '').trim() },
    fidoList || pcsc ? 'Security token inventory sample' : 'No FIDO/PCSC tools detected', []);
  features[152] = guidanceFeature('info', { cmd: 'fido2-token -L' }, 'FIDO2 credential explorer (guidance; may need user presence)', []);
  features[153] = guidanceFeature('info', {}, 'Token touch tester — user presence (guidance)', []);
  features[154] = guidanceFeature('info', {}, 'PIN retry warning — remaining attempts (guidance)', []);
  features[155] = makeFeature(pcscd || pcsc ? 'ok' : 'info',
    { pcscd: (pcscd ?? '').trim() },
    pcscd ? `Smart-card reader diagnostic: pcscd ${(pcscd ?? '').trim()}` : 'pcscd not active', []);
  features[156] = guidanceFeature('info', {}, 'Hardware token application map (guidance)', []);
  features[157] = guidanceFeature('info', {}, 'Token removal lock action — lock session on unplug (guidance)', []);
  features[158] = guidanceFeature('info', { transports: ['usb', 'nfc', 'bluetooth'] },
    'FIDO transport inspector (guidance)', []);
  features[159] = guidanceFeature('info', {}, 'Token enrollment checklist — backup auth first (guidance)', []);
  features[160] = guidanceFeature('info', {}, 'Hardware credential recovery planner — no secrets stored (guidance)', []);
  return { available: Boolean(fido || pcsc || pcscd), features };
  } catch {
    return emptyCollector();
  }
}
