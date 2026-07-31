// security-controls intelligence — features 101–110.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectSecurityControlsIntelligence() {
  try {

  const capsh = await cmd('which', ['capsh'], 1500);
  const getcap = await cmd('which', ['getcap'], 1500);
  const aa = await cmd('aa-status', [], 4_000);
  const se = await cmd('getenforce', [], 2_000);
  const ausearch = await cmd('which', ['ausearch'], 1500);
  const aureport = await cmd('which', ['aureport'], 1500);
  const audit = ausearch ? await cmd('ausearch', ['-m', 'AVC,USER_AVC', '-ts', 'recent'], 8_000) : null;
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[101] = makeFeature(capsh ? 'ok' : 'info', { present: Boolean(capsh) }, capsh ? 'Capability Inspector ready' : 'capsh missing', []);
  features[102] = guidanceFeature('info', { getcap: Boolean(getcap) }, 'setcap Manager (guidance mutator)', []);
  features[103] = guidanceFeature('info', {}, 'Seccomp Profile Builder (guidance)', []);
  features[104] = guidanceFeature('info', { journal: 'SECCOMP' }, 'Seccomp Violation Monitor (guidance)', []);
  features[105] = makeFeature(aa ? 'ok' : 'info', { sample: (aa ?? '').slice(0, 500) }, aa ? 'AppArmor Profile Editor inventory' : 'aa-status unavailable', []);
  features[106] = makeFeature(se ? 'ok' : 'info', { mode: (se ?? '').trim() }, se ? `SELinux Context Browser base: ${(se ?? '').trim()}` : 'getenforce unavailable', []);
  features[107] = makeFeature(audit != null ? 'ok' : 'info', { sample: (audit ?? '').slice(0, 600) }, audit != null ? 'auditd Event Viewer sample' : 'ausearch unavailable', []);
  features[108] = makeFeature(ausearch ? 'ok' : 'info', { present: Boolean(ausearch) }, 'ausearch Query Builder readiness', []);
  features[109] = makeFeature(aureport ? 'ok' : 'info', { present: Boolean(aureport) }, 'aureport Dashboard readiness', []);
  features[110] = guidanceFeature('info', {}, 'Landlock Ruleset Builder (guidance)', []);
  return { available: Boolean(capsh || se || aa || ausearch), features };
  } catch {
    return emptyCollector();
  }
}
