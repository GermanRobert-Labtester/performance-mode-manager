// proc-syscall intelligence — features 1–10.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector, readSys,
} from './helpers.js';
import { commandAvailable } from '../exec.js';

const PROBED_TOOLS = ['strace', 'ltrace', 'pmap', 'fuser', 'lsof', 'pstree', 'taskset'] as const;

export async function collectProcSyscallIntelligence() {
  try {

  // Seven independent PATH probes that were spawning one process at a time.
  const presence = await Promise.all(PROBED_TOOLS.map(bin => commandAvailable(bin)));
  const tools: Record<string, boolean> = {};
  PROBED_TOOLS.forEach((bin, i) => { tools[bin] = presence[i]; });

  // This used to run `lsof -n -P`, an unfiltered scan of every open file on the
  // system. On the development machine that is 61 MB of output over ~4 s — and
  // `cmd` caps stdout at 4 MB, so the child was killed and the result thrown
  // away every time. The collector paid the full wall-clock cost and then
  // reported `lines: 1` from the empty string, which is what the user saw.
  // `/proc/sys/fs/file-nr` is the kernel's own counter for the same quantity:
  // one cheap read, and correct.
  const [pstree, fileNr, selfStatus] = await Promise.all([
    tools.pstree ? cmd('pstree', ['-p'], 5_000) : Promise.resolve(null),
    readSys('/proc/sys/fs/file-nr'),
    cmd('cat', ['/proc/self/status'], 2_000),
  ]);
  const allocatedHandles = Number.parseInt(String(fileNr ?? '').trim().split(/\s+/)[0] ?? '', 10);
  const openFileHandles = Number.isFinite(allocatedHandles) ? allocatedHandles : null;
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[1] = makeFeature(tools.strace ? 'ok' : 'info', { present: tools.strace }, tools.strace ? 'strace Explorer ready' : 'strace not installed', []);
  features[2] = makeFeature(tools.ltrace ? 'ok' : 'info', { present: tools.ltrace }, tools.ltrace ? 'ltrace Explorer ready' : 'ltrace not installed', []);
  features[3] = guidanceFeature('info', { note: 'PTRACE_ATTACH requires CAP_SYS_PTRACE / yama' }, 'ptrace Session Manager — attach safely (guidance)', ['Prefer gdb/rr wrappers; respect Yama ptrace_scope']);
  features[4] = makeFeature(selfStatus ? 'ok' : 'info', { sample: (selfStatus ?? '').slice(0, 600) }, 'procfs Process Inspector sample from /proc/self', []);
  features[5] = guidanceFeature('info', { api: 'pidfd_open/pidfd_send_signal' }, 'pidfd Process Controller — race-free signals (guidance)', []);
  features[6] = makeFeature(tools.pmap ? 'ok' : 'info', { present: tools.pmap }, tools.pmap ? 'pmap Memory Viewer available' : 'pmap not installed', []);
  features[7] = makeFeature(tools.fuser ? 'ok' : 'info', { present: tools.fuser }, tools.fuser ? 'fuser Resource Finder available' : 'fuser not installed', []);
  features[8] = makeFeature(
    tools.lsof ? 'ok' : 'info',
    { present: tools.lsof, openFileHandles },
    tools.lsof
      ? `lsof Integration inventory — kernel reports ${openFileHandles ?? 'an unknown number of'} open file handles system-wide`
      : 'lsof not installed',
    [],
  );
  features[9] = makeFeature(pstree ? 'ok' : 'info', { tree: (pstree ?? '').slice(0, 1200) }, pstree ? 'pstree Visualizer sample' : 'pstree unavailable', []);
  features[10] = guidanceFeature('info', { cmd: 'taskset -pc <pid>' }, 'taskset CPU Affinity Editor (guidance; mutator)', []);
  return { available: Object.values(tools).some(Boolean) || Boolean(selfStatus), features };
  } catch {
    return emptyCollector();
  }
}
