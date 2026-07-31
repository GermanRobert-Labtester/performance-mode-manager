// debuggers intelligence — features 61–70.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectDebuggersIntelligence() {
  try {

  const tools: Record<string, boolean> = {};
  for (const b of ['gdb','gdbserver','rr','valgrind','eu-readelf','llvm-dwarfdump']) {
    tools[b] = Boolean(await cmd('which', [b], 1500));
  }
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[61] = makeFeature(tools.gdb ? 'ok' : 'info', { gdb: tools.gdb }, tools.gdb ? 'GDB Session Manager ready' : 'gdb not installed', []);
  features[62] = guidanceFeature('info', { cmd: 'gdb -tui' }, 'GDB TUI Launcher (guidance)', []);
  features[63] = makeFeature(tools.gdbserver ? 'ok' : 'info', { present: tools.gdbserver }, tools.gdbserver ? 'gdbserver Controller ready' : 'gdbserver missing', []);
  features[64] = makeFeature(tools.rr ? 'ok' : 'info', { present: tools.rr }, tools.rr ? 'rr Record-and-Replay available' : 'rr not installed', []);
  features[65] = makeFeature(tools.valgrind ? 'ok' : 'info', { present: tools.valgrind }, tools.valgrind ? 'Valgrind Memcheck Runner ready' : 'valgrind missing', []);
  features[66] = guidanceFeature('info', { tool: 'callgrind' }, 'Valgrind Callgrind Runner (guidance)', []);
  features[67] = guidanceFeature('info', { tool: 'massif' }, 'Massif Memory Profiler (guidance)', []);
  features[68] = guidanceFeature('info', { tool: 'helgrind' }, 'Helgrind Race Detector (guidance)', []);
  features[69] = guidanceFeature('info', { tool: 'drd' }, 'DRD Thread Analyzer (guidance)', []);
  features[70] = makeFeature(tools['eu-readelf'] || tools['llvm-dwarfdump'] ? 'ok' : 'info', { eu: tools['eu-readelf'], llvm: tools['llvm-dwarfdump'] }, 'Dwarf Symbol Inspector inventory', []);
  return { available: Object.values(tools).some(Boolean), features };
  } catch {
    return emptyCollector();
  }
}
