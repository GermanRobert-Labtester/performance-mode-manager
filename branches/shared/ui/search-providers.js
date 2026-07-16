// The providers that feed the global search index with live system data.
//
// search-index.js takes its sources as injected providers and does no I/O of
// its own — that is what keeps /proc-reading code out of a module the
// sandboxed renderer imports. This module is the other half of that bargain:
// the one place that knows a process row has a `pid`, a fwupd payload has a
// `devices` array, and a security audit may report `available: false`.
//
// Every provider returns a list, always. The underlying services already
// swallow their own errors and hand back shapes like `{ services: [], error }`,
// so the job here is translation, not error handling — and a source that has
// nothing to say contributes nothing rather than a row apologising for itself.
// A row like "fwupd not installed" would match a query on no evidence and push
// a real answer down the list.

import { allActions } from './action-registry.js';
import { KNOWN_KERNEL_PARAMS } from '../tuning/kernel-cmdline-service.js';
import { warn } from '../log.js';

// Which screen owns each kind of answer. Searching "i2c" turns up a kernel
// message, a parameter and a process at once, and the spec's complaint is that
// today you must already know which of five screens holds each one — so every
// row carries the action that takes you there. It also keeps the palette's
// contract intact: a hit still resolves to an action id, whatever it is a hit on.
const OWNING_SCREEN = Object.freeze({
  Processes: 'nav.processes',
  Services: 'nav.services',
  Kernel: 'nav.kernelParams',
  Journal: 'nav.health',
  Firmware: 'nav.firmware',
  Memory: 'nav.memory',
  Security: 'nav.security',
  Codex: 'nav.codex',
  'Linux Deep': 'nav.linuxDeep',
  'Linux V3': 'nav.linuxV3',
  'Linux V4': 'nav.linuxV4',
  'Linux V5': 'nav.linuxV5',
  'Linux V6': 'nav.linuxV6',
  'Linux V7': 'nav.linuxV7',
});

/** How many journal lines to pull. Enough to cover a recent fault, not a log dump. */
const JOURNAL_LINES = 60;

/** Security audit entries. The list is exposure-sorted, so this keeps the worst. */
const SERVICE_LIMIT = 40;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * The program name out of a full command line: `/usr/lib64/firefox/firefox
 * -contentproc …` → `firefox`. Deliberately naive — a command line is not a
 * path, and this only needs to be right often enough to search by.
 */
function executableOf(command) {
  const first = String(command ?? '').trim().split(/\s+/)[0] ?? '';
  return first.split('/').pop() || first;
}

/**
 * Build the standard provider set over the real services.
 *
 * Each service is injected so tests can fake it and so the callers (TUI, GUI
 * main) can pass their own instances rather than this module reaching for
 * singletons.
 *
 * @param {object} services
 * @param {{ getProcesses: Function }} services.monitor
 * @param {{ getSecurityAudit: Function }} services.systemdAdmin
 * @param {{ getKernelRingBuffer: Function }} services.systemHealth
 * @param {{ getFwupdDevices: Function }} services.firmware
 * @returns {{ category: string, load: () => Promise<object[]> }[]}
 */
export function createSystemProviders({ monitor, systemdAdmin, systemHealth, firmware, linuxWide, linuxDeep, linuxV3, linuxV4, linuxV5, linuxV6, linuxV7 } = {}) {
  return [
    {
      category: 'Actions',
      // Straight off the registry rather than a second hand-kept list: if the
      // two drifted, search and the command palette would disagree about what
      // the app can do.
      load: async () => allActions().map(action => ({
        id: action.id,
        title: action.title,
        subtitle: action.description ?? '',
        data: { actionId: action.id }
      }))
    },
    {
      category: 'Kernel',
      // Static, but searched by the name people actually know a parameter by —
      // `i2c_designware.disable_runtime_pm`, not "Disable I2C runtime power
      // management". Both are matchable; the key leads.
      load: async () => KNOWN_KERNEL_PARAMS.map(param => ({
        id: param.key,
        title: param.key,
        subtitle: param.label ?? param.description ?? '',
        data: { paramKey: param.key, category: param.category, navActionId: OWNING_SCREEN.Kernel }
      }))
    },
    {
      category: 'Processes',
      load: async () => {
        // Already cached and already returns [] on failure — the cheapest of
        // the live sources, and the only one that never shells out.
        const processes = asArray(await monitor?.getProcesses());
        return processes.map(proc => ({
          id: `pid:${proc.pid}`,
          title: proc.name ?? String(proc.pid),
          subtitle: `pid ${proc.pid} · ${Number(proc.cpu ?? 0).toFixed(1)}% cpu`,
          // The executable and the pid: the only two things anyone types to
          // find a process. Not the full command line, which is what the title
          // shows — a 400-character firefox invocation contains a subsequence
          // of nearly any query, so matching it made every browser tab an
          // "i2c" hit. Not the subtitle either: i-2-c is a subsequence of
          // "pid 6170 · 2.9% cpu".
          keywords: `${executableOf(proc.name)} ${proc.pid}`,
          data: { pid: proc.pid, killable: proc.killable === true, navActionId: OWNING_SCREEN.Processes }
        }));
      }
    },
    {
      category: 'Services',
      load: async () => {
        const audit = await systemdAdmin?.getSecurityAudit(SERVICE_LIMIT);
        if (audit?.available === false) return [];
        return asArray(audit?.services).map(service => ({
          id: service.unit,
          title: service.unit,
          subtitle: `exposure ${service.exposure} · ${service.predicate}`,
          // Also generated: the unit name is the whole of what people search
          // services by, and it is already the title.
          keywords: service.unit,
          data: { unit: service.unit, exposure: service.exposure, navActionId: OWNING_SCREEN.Services }
        }));
      }
    },
    {
      category: 'Journal',
      load: async () => {
        const buffer = await systemHealth?.getKernelRingBuffer(JOURNAL_LINES);
        return asArray(buffer?.messages).map((message, index) => ({
          // journald lines carry no stable id, and two identical warnings are
          // genuinely two events — so the position is the id.
          id: `journal:${index}`,
          title: message.line,
          subtitle: message.match?.summary ?? message.priority ?? '',
          data: { priority: message.priority ?? 'info', match: message.match ?? null, navActionId: OWNING_SCREEN.Journal }
        }));
      }
    },
    {
      category: 'Firmware',
      load: async () => {
        const payload = await firmware?.getFwupdDevices();
        if (payload?.available === false) return [];
        return asArray(payload?.devices).map(device => ({
          id: device.id ?? device.name,
          title: device.name,
          subtitle: [device.vendor, device.version && `v${device.version}`].filter(Boolean).join(' · '),
          data: { deviceId: device.id ?? null, version: device.version ?? null, navActionId: OWNING_SCREEN.Firmware }
        }));
      }
    },
    {
      category: 'Memory',
      load: async () => {
        const snap = await linuxWide?.getSnapshot?.();
        const mem = snap?.subsystems?.memory;
        if (!mem) return [];
        const rows = [];
        for (const proc of asArray(mem.oomDashboard?.topKillCandidates).slice(0, 12)) {
          rows.push({
            id: `oom:${proc.pid}`,
            title: `${proc.comm} (OOM ${proc.oomScore})`,
            subtitle: `pid ${proc.pid} · ${proc.bandLabel ?? proc.band}`,
            keywords: `oom ${proc.comm} ${proc.pid}`,
            data: { pid: proc.pid, navActionId: OWNING_SCREEN.Memory },
          });
        }
        if (mem.swappiness?.shouldChange) {
          rows.push({
            id: 'swappiness',
            title: `swappiness ${mem.swappiness.current} → ${mem.swappiness.recommended}`,
            subtitle: mem.swappiness.reason ?? '',
            keywords: 'swappiness vm memory swap',
            data: { navActionId: OWNING_SCREEN.Memory },
          });
        }
        if ((mem.oomTimeline?.total ?? 0) > 0) {
          rows.push({
            id: 'oom-timeline',
            title: `${mem.oomTimeline.total} recent OOM kill(s)`,
            subtitle: 'Kernel log OOM events',
            keywords: 'oom kill oom-killer memory',
            data: { navActionId: OWNING_SCREEN.Memory },
          });
        }
        return rows;
      },
    },
    {
      category: 'Security',
      load: async () => {
        const snap = await linuxWide?.getSnapshot?.();
        const sel = snap?.surface?.selinux;
        const mac = snap?.surface?.mac;
        if (!sel?.available && !snap?.surface?.apparmor?.available) return [];
        const rows = [];
        if (mac?.framework?.primary) {
          rows.push({
            id: 'mac-framework',
            title: `MAC: ${mac.framework.label ?? mac.framework.primary}`,
            subtitle: `SELinux ${sel?.enforcing ?? '—'}`,
            keywords: 'selinux apparmor mac security',
            data: { navActionId: OWNING_SCREEN.Security },
          });
        }
        for (const off of asArray(sel?.timeline?.topOffenders).slice(0, 8)) {
          rows.push({
            id: `avc:${off.comm}`,
            title: `SELinux denial: ${off.comm}`,
            subtitle: `${off.count} denial(s)`,
            keywords: `selinux avc denied ${off.comm}`,
            data: { navActionId: OWNING_SCREEN.Security },
          });
        }
        for (const fix of asArray(sel?.fixes).slice(0, 5)) {
          rows.push({
            id: `fix:${fix.id}`,
            title: fix.title,
            subtitle: fix.type ?? '',
            keywords: `selinux ${fix.type} ${fix.title}`,
            data: { navActionId: OWNING_SCREEN.Security },
          });
        }
        return rows;
      },
    },
    {
      category: 'Linux-wide',
      load: async () => {
        const snap = await linuxWide?.getSnapshot?.();
        if (!snap?.subsystems) return [];
        const rows = [];
        if (snap.subsystems.gpu?.overview?.count) {
          rows.push({
            id: 'gpu-overview',
            title: `${snap.subsystems.gpu.overview.count} GPU(s) detected`,
            subtitle: 'VRAM and thermals',
            keywords: 'gpu nvidia amdgpu vram',
            data: { navActionId: OWNING_SCREEN.Codex },
          });
        }
        if (snap.subsystems.timeSync?.report && !snap.subsystems.timeSync.report.healthy) {
          rows.push({
            id: 'clock-drift',
            title: 'Clock sync degraded',
            subtitle: (snap.subsystems.timeSync.report.blockers ?? [])[0] ?? '',
            keywords: 'chrony ntp clock time sync',
            data: { navActionId: OWNING_SCREEN.Codex },
          });
        }
        if (snap.subsystems.storage?.risk?.level === 'critical') {
          rows.push({
            id: 'storage-risk',
            title: 'Storage health critical',
            subtitle: `Risk score ${snap.subsystems.storage.risk.score}`,
            keywords: 'smart disk storage health',
            data: { navActionId: OWNING_SCREEN.Codex },
          });
        }
        return rows;
      },
    },
    {
      category: 'Linux Deep',
      load: async () => {
        const snap = await linuxDeep?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-deep:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux Deep #${id}`,
            keywords: feat.narrative ?? `feature ${id}`,
            data: { navActionId: OWNING_SCREEN['Linux Deep'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
    {
      category: 'Linux V3',
      load: async () => {
        const snap = await linuxV3?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-v3:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux V3 #${id}`,
            keywords: feat.narrative ?? `feature ${id} container dns podman luks`,
            data: { navActionId: OWNING_SCREEN['Linux V3'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
    {
      category: 'Linux V4',
      load: async () => {
        const snap = await linuxV4?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-v4:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux V4 #${id}`,
            keywords: feat.narrative ?? `feature ${id} landlock seccomp ptp tls multipath`,
            data: { navActionId: OWNING_SCREEN['Linux V4'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
    {
      category: 'Linux V5',
      load: async () => {
        const snap = await linuxV5?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-v5:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux V5 #${id}`,
            keywords: feat.narrative ?? `feature ${id} lvm bluetooth fido pcie waydroid`,
            data: { navActionId: OWNING_SCREEN['Linux V5'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
    {
      category: 'Linux V6',
      load: async () => {
        const snap = await linuxV6?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-v6:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux V6 #${id}`,
            keywords: feat.narrative ?? `feature ${id} usb thunderbolt bluetooth libinput tablet webcam udev portal clipboard`,
            data: { navActionId: OWNING_SCREEN['Linux V6'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
    {
      category: 'Linux V7',
      load: async () => {
        const snap = await linuxV7?.getSnapshot?.();
        if (!snap?.features) return [];
        const rows = [];
        for (const [id, feat] of Object.entries(snap.features)) {
          if (feat.status !== 'warning' && feat.status !== 'error') continue;
          rows.push({
            id: `linux-v7:${id}`,
            title: feat.narrative?.slice(0, 80) ?? `Feature #${id}`,
            subtitle: `Linux V7 #${id}`,
            keywords: feat.narrative ?? `feature ${id} strace perf ebpf ftrace cgroup namespace gdb`,
            data: { navActionId: OWNING_SCREEN['Linux V7'] },
          });
          if (rows.length >= 12) break;
        }
        return rows;
      },
    },
  ];
}

/**
 * The default index over the real service singletons.
 *
 * Built once, lazily, and shared: the TUI and the GUI main process both want
 * exactly this, and building it twice would mean two caches racing each other
 * over the same /proc.
 *
 * Only ever called from a privileged context — the sandboxed renderer reaches
 * this through IPC, because the imports below pull in fs and child_process.
 */
let defaultIndex = null;

export async function getDefaultSearchIndex() {
  if (defaultIndex) return defaultIndex;

  const [{ createSearchIndex }, monitor, systemdAdmin, systemHealth, firmware, linuxWide, linuxDeep, linuxV3, linuxV4, linuxV5, linuxV6, linuxV7] = await Promise.all([
    import('./search-index.js'),
    import('../monitoring/monitor-service.js').then(m => m.default),
    import('../monitoring/systemd-admin-service.js').then(m => m.default),
    import('../monitoring/system-health-service.js').then(m => m.default),
    import('../monitoring/firmware-service.js').then(m => m.default),
    import('../monitoring/linux-wide-service.js').then(m => m.default),
    import('../linux-deep/index.js').then(m => new m.LinuxDeepService()),
    import('../linux-v3/index.js').then(m => new m.LinuxV3Service()),
    import('../linux-v4/index.js').then(m => new m.LinuxV4Service()),
    import('../linux-v5/index.js').then(m => new m.LinuxV5Service()),
    import('../linux-v6/index.js').then(m => new m.LinuxV6Service()),
    import('../linux-v7/index.js').then(m => new m.LinuxV7Service()),
  ]);

  defaultIndex = createSearchIndex({
    providers: createSystemProviders({ monitor, systemdAdmin, systemHealth, firmware, linuxWide, linuxDeep, linuxV3, linuxV4, linuxV5, linuxV6, linuxV7 }),
    logWarn: message => warn('search', message)
  });
  return defaultIndex;
}

export default createSystemProviders;
