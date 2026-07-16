// proc-syscall intelligence — features 1–10.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectProcSyscallIntelligence() {
  try {

  const which = async (bin) => Boolean(await cmd('which', [bin], 1500));
  const tools = {};
  for (const b of ['strace','ltrace','pmap','fuser','lsof','pstree','taskset']) tools[b] = await which(b);
  const pstree = tools.pstree ? await cmd('pstree', ['-p'], 5_000) : null;
  const lsofSample = tools.lsof ? await cmd('lsof', ['-n', '-P'], 6_000) : null;
  const selfStatus = await cmd('cat', ['/proc/self/status'], 2_000);
  const features = {};
  features[1] = makeFeature(tools.strace ? 'ok' : 'info', { present: tools.strace }, tools.strace ? 'strace Explorer ready' : 'strace not installed', []);
  features[2] = makeFeature(tools.ltrace ? 'ok' : 'info', { present: tools.ltrace }, tools.ltrace ? 'ltrace Explorer ready' : 'ltrace not installed', []);
  features[3] = guidanceFeature('info', { note: 'PTRACE_ATTACH requires CAP_SYS_PTRACE / yama' }, 'ptrace Session Manager — attach safely (guidance)', ['Prefer gdb/rr wrappers; respect Yama ptrace_scope']);
  features[4] = makeFeature(selfStatus ? 'ok' : 'info', { sample: (selfStatus ?? '').slice(0, 600) }, 'procfs Process Inspector sample from /proc/self', []);
  features[5] = guidanceFeature('info', { api: 'pidfd_open/pidfd_send_signal' }, 'pidfd Process Controller — race-free signals (guidance)', []);
  features[6] = makeFeature(tools.pmap ? 'ok' : 'info', { present: tools.pmap }, tools.pmap ? 'pmap Memory Viewer available' : 'pmap not installed', []);
  features[7] = makeFeature(tools.fuser ? 'ok' : 'info', { present: tools.fuser }, tools.fuser ? 'fuser Resource Finder available' : 'fuser not installed', []);
  features[8] = makeFeature(lsofSample ? 'ok' : (tools.lsof ? 'ok' : 'info'), { lines: (lsofSample ?? '').split('\n').length, sample: (lsofSample ?? '').slice(0, 400) }, tools.lsof ? 'lsof Integration inventory' : 'lsof not installed', []);
  features[9] = makeFeature(pstree ? 'ok' : 'info', { tree: (pstree ?? '').slice(0, 1200) }, pstree ? 'pstree Visualizer sample' : 'pstree unavailable', []);
  features[10] = guidanceFeature('info', { cmd: 'taskset -pc <pid>' }, 'taskset CPU Affinity Editor (guidance; mutator)', []);
  return { available: Object.values(tools).some(Boolean) || Boolean(selfStatus), features };
  } catch {
    return emptyCollector();
  }
}
