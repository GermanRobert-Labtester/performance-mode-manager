// Smart Cards & FIDO2 intelligence — features 41–50.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectSmartcardIntelligence() {
  try {
    
    const pcsc = await cmd('systemctl', ['is-active', 'pcscd'], 3_000);
    const whichPcsc = await cmd('which', ['pcsc_scan'], 2_000);
    const p11 = await cmd('which', ['p11-tool'], 2_000) ?? await cmd('which', ['pkcs11-tool'], 2_000);
    const fido = await cmd('which', ['fido2-token'], 2_000);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[41] = makeFeature(pcsc || whichPcsc ? 'ok' : 'info', { pcscd: pcsc?.trim(), pcsc_scan: Boolean(whichPcsc) },
      pcsc ? `pcscd ${pcsc.trim()}` : 'pcscd not active', []);
    features[42] = guidanceFeature('info', { tool: 'pcsc_scan' }, 'Smart card ATR decoder (guidance)', []);
    features[43] = makeFeature(p11 ? 'ok' : 'info', { tool: Boolean(p11) }, p11 ? 'PKCS#11 tools present' : 'No pkcs11-tool/p11-tool', []);
    features[44] = guidanceFeature('info', {}, 'PIV slot and certificate lifecycle manager (guidance)', []);
    features[45] = guidanceFeature('info', { tools: ['ssh-add -s'] }, 'SSH PKCS#11 enrollment wizard (guidance)', []);
    features[46] = makeFeature(fido ? 'ok' : 'info', {}, fido ? 'fido2-token available' : 'libfido2 tools missing', []);
    features[47] = guidanceFeature('info', {}, 'FIDO2 touch and PIN policy tester (guidance)', []);
    features[48] = guidanceFeature('info', { pam: 'pam_u2f' }, 'PAM U2F redundancy planner (guidance)', []);
    features[49] = guidanceFeature('info', {}, 'Smart card removal session lock (guidance)', []);
    features[50] = guidanceFeature('info', {}, 'Enterprise certificate login preflight (guidance)', []);
    return { available: Boolean(pcsc || p11 || fido), features };

  } catch {
    return emptyCollector();
  }
}
