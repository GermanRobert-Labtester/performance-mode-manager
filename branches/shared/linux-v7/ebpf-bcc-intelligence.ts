// ebpf-bcc intelligence — features 21–30.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectEbpfBccIntelligence() {
  try {

  const bpftrace = await cmd('which', ['bpftrace'], 2_000);
  const bpftool = await cmd('which', ['bpftool'], 2_000);
  const progs = bpftool ? await cmd('bpftool', ['prog', 'show'], 6_000) : null;
  const maps = bpftool ? await cmd('bpftool', ['map', 'show'], 6_000) : null;
  const btf = await cmd('sh', ['-c', 'test -e /sys/kernel/btf/vmlinux && echo yes'], 2_000);
  const bcc = await cmd('ls', ['/usr/share/bcc/tools'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[21] = makeFeature(bpftrace ? 'ok' : 'info', { present: Boolean(bpftrace) }, bpftrace ? 'bpftrace Script Runner ready (approved scripts only)' : 'bpftrace not installed', []);
  features[22] = makeFeature(bcc ? 'ok' : 'info', { tools: (bcc ?? '').split('\n').filter(Boolean).slice(0, 20) }, bcc ? 'BCC Tool Catalog inventory' : 'BCC tools path missing', []);
  features[23] = makeFeature(progs != null ? 'ok' : 'info', { sample: (progs ?? '').slice(0, 800) }, progs != null ? 'bpftool Program Viewer sample' : 'bpftool unavailable', []);
  features[24] = makeFeature(maps != null ? 'ok' : 'info', { sample: (maps ?? '').slice(0, 600) }, maps != null ? 'BPF Map Explorer sample' : 'bpftool map show unavailable', []);
  features[25] = guidanceFeature('info', {}, 'BPF Verifier Log Viewer — capture rejected load logs (guidance)', []);
  features[26] = guidanceFeature('info', { cmd: 'bpftool net / cgroup / link show' }, 'BPF Attachment Map (guidance)', []);
  features[27] = guidanceFeature('info', {}, 'BPF Ring-Buffer Monitor (guidance)', []);
  features[28] = makeFeature((btf || '').includes('yes') ? 'ok' : 'info', { btfVmlinux: (btf || '').includes('yes') }, 'CO-RE Compatibility Checker — BTF vmlinux presence', []);
  features[29] = guidanceFeature('info', { path: '/sys/kernel/btf/vmlinux' }, 'BTF Type Browser (guidance)', []);
  features[30] = guidanceFeature('info', { cmd: 'bpftool gen skeleton' }, 'libbpf Skeleton Generator (guidance)', []);
  return { available: Boolean(bpftrace || bpftool || bcc), features };
  } catch {
    return emptyCollector();
  }
}
