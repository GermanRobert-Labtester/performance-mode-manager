// kernel-tracing intelligence — features 31–40.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectKernelTracingIntelligence() {
  try {

  const tracefs = await cmd('sh', ['-c', 'test -d /sys/kernel/tracing && echo yes || test -d /sys/kernel/debug/tracing && echo yes'], 2_000);
  const available = (tracefs || '').includes('yes');
  const events = available ? await cmd('sh', ['-c', 'ls /sys/kernel/tracing/events 2>/dev/null | head -40 || ls /sys/kernel/debug/tracing/events 2>/dev/null | head -40'], 4_000) : null;
  const tracecmd = await cmd('which', ['trace-cmd'], 1500);
  const kshark = await cmd('which', ['kernelshark'], 1500);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[31] = makeFeature(available ? 'ok' : 'info', { events: (events ?? '').split('\n').filter(Boolean).slice(0, 30) }, available ? 'tracefs Browser inventory' : 'tracefs not mounted/accessible', []);
  features[32] = guidanceFeature('info', {}, 'ftrace Function Tracer (guidance; needs CAP_SYS_ADMIN)', []);
  features[33] = guidanceFeature('info', { tracer: 'function_graph' }, 'Function-Graph Viewer (guidance)', []);
  features[34] = makeFeature(events ? 'ok' : 'info', { catalog: (events ?? '').slice(0, 600) }, events ? 'Tracepoint Catalog sample' : 'No tracepoint listing', []);
  features[35] = guidanceFeature('info', {}, 'Kprobe Builder — dynamic kernel probes (guidance-only mutator)', []);
  features[36] = guidanceFeature('info', {}, 'Kretprobe Builder (guidance-only mutator)', []);
  features[37] = guidanceFeature('info', {}, 'Uprobe Builder (guidance-only mutator)', []);
  features[38] = guidanceFeature('info', {}, 'Uretprobe Builder (guidance-only mutator)', []);
  features[39] = makeFeature(tracecmd ? 'ok' : 'info', { present: Boolean(tracecmd) }, tracecmd ? 'trace-cmd Controller ready' : 'trace-cmd not installed', []);
  features[40] = makeFeature(kshark ? 'ok' : 'info', { present: Boolean(kshark) }, kshark ? 'KernelShark Launcher available' : 'kernelshark not installed', []);
  return { available: available || Boolean(tracecmd || kshark), features };
  } catch {
    return emptyCollector();
  }
}
