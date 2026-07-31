// Tracing / bpftrace catalog intelligence — features 11–20.

import { cmd, makeFeature, type FeatureMap } from './helpers.js';
import { BPFTRACE_SCRIPTS, listBpftraceScripts } from '../codex/bpftrace-library.js';

const THEME_MAP = Object.freeze({
  11: ['syscall'],
  12: ['sched'],
  13: ['lock', 'mutex', 'spin'],
  14: ['all'],
  15: ['malloc'],
  16: ['fanotify', 'inotify'],
  17: ['runq', 'runqlat', 'sched'],
  18: ['offcpu', 'profile'],
  19: ['block', 'bio'],
  20: ['irq'],
});

export function filterScriptsByTheme(themeIds: readonly string[] = []) {
  if (themeIds.includes('all')) return [...BPFTRACE_SCRIPTS];
  return BPFTRACE_SCRIPTS.filter(s => {
    const hay = `${s.id} ${s.title} ${s.description} ${s.script}`.toLowerCase();
    return themeIds.some(t => hay.includes(t));
  });
}

export async function inspectBpftraceLibrary() {
  const which = await cmd('which', ['bpftrace']);
  const installed = Boolean(which?.trim());
  const scripts = listBpftraceScripts();
  const available = true;
  const features: FeatureMap = {};
  for (const [featureId, themes] of Object.entries(THEME_MAP)) {
    const id = Number.parseInt(featureId, 10);
    const themed = filterScriptsByTheme(themes);
    features[id] = makeFeature(
      installed ? 'ok' : 'info',
      {
        bpftraceInstalled: installed,
        scriptCount: id === 14 ? scripts.length : themed.length,
        scripts: (id === 14 ? scripts : themed).slice(0, 8).map(s => ({
          id: s.id, title: s.title, overhead: s.overhead, privilege: s.privilege,
        })),
      },
      id === 14
        ? `bpftrace library: ${scripts.length} curated scripts`
        : `${themed.length} scripts for themes: ${themes.join(', ')}`,
      !installed ? ['Install bpftrace for live tracing (root required)'] : [],
    );
  }
  return { available, features };
}

export async function collectTracingIntelligence() {
  return inspectBpftraceLibrary();
}
