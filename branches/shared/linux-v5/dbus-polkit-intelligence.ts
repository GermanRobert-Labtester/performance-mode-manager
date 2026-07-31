// D-Bus & Polkit intelligence — features 21–30.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectDbusPolkitIntelligence() {
  try {
    
    const busctl = await cmd('busctl', ['list'], 6_000);
    const names = (busctl ?? '').split('\n').filter(l => l.trim() && !l.startsWith('NAME')).slice(0, 40);
    let polkitActions: string[] = [];
    try {
      const { readdir } = await import('fs/promises');
      polkitActions = await readdir('/usr/share/polkit-1/actions');
    } catch { polkitActions = []; }
    const pkcheck = await cmd('which', ['pkcheck'], 2_000);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[21] = guidanceFeature('info', { tool: 'busctl monitor' }, 'D-Bus traffic flight recorder (guidance — attach on demand)', []);
    features[22] = makeFeature(names.length ? 'ok' : 'info', { names: names.slice(0, 20) },
      names.length ? `${names.length} bus name row(s) via busctl list` : 'busctl unavailable', []);
    features[23] = guidanceFeature('info', {}, 'D-Bus activation loop detector (guidance)', []);
    features[24] = guidanceFeature('info', { tools: ['eBPF', 'sd-bus'] }, 'D-Bus method latency profiler (guidance)', []);
    features[25] = guidanceFeature('info', { cmd: 'busctl introspect' }, 'D-Bus interface compatibility diff (guidance)', []);
    features[26] = guidanceFeature('info', {}, 'D-Bus policy rule linter (guidance)', []);
    features[27] = makeFeature(polkitActions.length ? 'ok' : 'info', { count: polkitActions.length, sample: polkitActions.slice(0, 15) },
      polkitActions.length ? `${polkitActions.length} polkit action file(s)` : 'No polkit actions dir', []);
    features[28] = makeFeature(pkcheck ? 'ok' : 'info', { pkcheck: Boolean(pkcheck) },
      pkcheck ? 'pkcheck present for decision explainer' : 'pkcheck not installed', []);
    features[29] = guidanceFeature('info', {}, 'Polkit rule test harness (guidance)', []);
    features[30] = guidanceFeature('info', {}, 'Privileged helper boundary auditor (guidance)', []);
    return { available: names.length > 0 || polkitActions.length > 0, features };

  } catch {
    return emptyCollector();
  }
}
