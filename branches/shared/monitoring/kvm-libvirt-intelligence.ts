// KVM/libvirt VM topology, pinning, hugepages, and profile grading.

export interface VirshVm {
  id: number | null;
  name: string;
  state: string;
  running: boolean;
}

export interface PinnedVcpu {
  vcpu: number;
  cpuset: string;
}

export interface LibvirtAnalysis {
  cpuMode: string | null;
  vcpus: number;
  memoryMb: number | null;
  hugepages: boolean;
  pinnedVcpus: PinnedVcpu[];
  hostPassthrough: boolean;
  vfioPassthrough: boolean;
  emulatorPinned: boolean;
}

export function parseVirshList(text: unknown): VirshVm[] {
  const vms: VirshVm[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\d+|-)\s+(\S+)\s+(\S+)/.exec(line);
    if (!m || m[2] === 'Name') continue;
    vms.push({
      id: m[1] === '-' ? null : Number.parseInt(m[1], 10),
      name: m[2],
      state: m[3],
      running: m[3] === 'running',
    });
  }
  return vms;
}

export function analyzeLibvirtXml(xml: unknown): LibvirtAnalysis {
  const text = String(xml ?? '');
  const cpuMode = /<cpu[^>]*mode="([^"]+)"/.exec(text)?.[1] ?? null;
  const vcpus = Number.parseInt(/<vcpu[^>]*>(\d+)/.exec(text)?.[1] ?? '0', 10);
  const memoryKb = Number.parseInt(/<memory[^>]*>(\d+)/.exec(text)?.[1] ?? '0', 10);
  const hugepages = /<memoryBacking>[\s\S]*?<hugepages\/>/.test(text);
  const pinned = [...text.matchAll(/<vcpupin vcpu='(\d+)' cpuset='([^']+)'/g)]
    .map(m => ({ vcpu: Number.parseInt(m[1], 10), cpuset: m[2] }));
  const hostPassthrough = cpuMode === 'host-passthrough';
  const vfio = /vfio-pci|hostdev mode='subsystem'/.test(text);
  const emulatorpin = /<emulatorpin cpuset='([^']+)'/.exec(text)?.[1] ?? null;
  return {
    cpuMode,
    vcpus,
    memoryMb: memoryKb > 0 ? Math.round(memoryKb / 1024) : null,
    hugepages,
    pinnedVcpus: pinned,
    hostPassthrough,
    vfioPassthrough: vfio,
    emulatorPinned: Boolean(emulatorpin),
  };
}

export const VM_PROFILE_GRADES = Object.freeze({
  workstation: { requires: ['hostPassthrough'], prefers: ['pinnedVcpus'] },
  gaming: { requires: ['hostPassthrough', 'vfioPassthrough'], prefers: ['hugepages', 'pinnedVcpus'] },
  nfv: { requires: ['pinnedVcpus'], prefers: ['hugepages', 'emulatorPinned'] },
  server: { requires: [], prefers: ['hugepages'] },
} as const);

export type VmProfileId = keyof typeof VM_PROFILE_GRADES;

function capabilityPresent(analysis: LibvirtAnalysis, capability: keyof LibvirtAnalysis): boolean {
  const value = analysis[capability];
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

export function gradeVmProfile(analysis: LibvirtAnalysis, profileId: string = 'workstation') {
  const resolvedProfileId: VmProfileId = profileId in VM_PROFILE_GRADES
    ? profileId as VmProfileId
    : 'workstation';
  const spec = VM_PROFILE_GRADES[resolvedProfileId];
  const missing: string[] = [];
  const warnings: string[] = [];
  for (const req of spec.requires) {
    if (!capabilityPresent(analysis, req)) missing.push(req);
  }
  for (const pref of spec.prefers) {
    if (!capabilityPresent(analysis, pref)) warnings.push(`Missing recommended: ${pref}`);
  }
  const score = Math.max(0, 100 - missing.length * 25 - warnings.length * 10);
  const ready = missing.length === 0;
  return {
    profileId: resolvedProfileId,
    score,
    ready,
    missing,
    warnings,
    grade: ready ? (warnings.length ? 'good' : 'excellent') : 'needs-work',
  };
}

export function buildGuestLatencyRisks(analysis: LibvirtAnalysis) {
  const risks: Array<{ level: 'warning' | 'info'; message: string }> = [];
  if (!analysis.hostPassthrough) {
    risks.push({ level: 'warning', message: 'CPU mode is not host-passthrough — timer drift may affect latency-sensitive guests' });
  }
  if (analysis.vcpus > 0 && analysis.pinnedVcpus.length < analysis.vcpus) {
    risks.push({ level: 'info', message: 'vCPUs are not fully pinned — host scheduler may cause jitter' });
  }
  if ((analysis.memoryMb ?? 0) >= 4096 && !analysis.hugepages) {
    risks.push({ level: 'info', message: 'Large guest without hugepages — TLB pressure may reduce performance' });
  }
  return risks;
}

export function parseHugepageInfo(meminfoText: unknown) {
  const text = String(meminfoText ?? '');
  const total = Number.parseInt(/HugePages_Total:\s+(\d+)/.exec(text)?.[1] ?? '0', 10);
  const free = Number.parseInt(/HugePages_Free:\s+(\d+)/.exec(text)?.[1] ?? '0', 10);
  const sizeKb = Number.parseInt(/Hugepagesize:\s+(\d+)/.exec(text)?.[1] ?? '2048', 10);
  return { total, free, sizeKb, availableMb: Math.round((free * sizeKb) / 1024) };
}
