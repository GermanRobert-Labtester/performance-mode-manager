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
import type { SearchCategory, SearchIndex, SearchProvider } from './search-index.js';
import {
  isRecord,
  recordAt,
  asRecordArray,
  textOf,
  finiteNumber,
  loadMemoryRows,
  loadSecurityRows,
  loadLinuxWideRows,
  type ProviderRow,
} from './search-provider-rows.js';

export type { ProviderRow };

export interface SystemSearchProvider extends SearchProvider {
  category: SearchCategory;
  load(): Promise<ProviderRow[]>;
}

interface SnapshotService {
  getSnapshot?(): Promise<unknown>;
}

export interface SearchProviderServices {
  monitor?: { getProcesses(): Promise<unknown> };
  systemdAdmin?: { getSecurityAudit(limit: number): Promise<unknown> };
  systemHealth?: { getKernelRingBuffer(lines: number): Promise<unknown> };
  firmware?: { getFwupdDevices(): Promise<unknown> };
  linuxWide?: SnapshotService;
  linuxDeep?: SnapshotService;
  linuxV3?: SnapshotService;
  linuxV4?: SnapshotService;
  linuxV5?: SnapshotService;
  linuxV6?: SnapshotService;
  linuxV7?: SnapshotService;
}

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

/**
 * The program name out of a full command line: `/usr/lib64/firefox/firefox
 * -contentproc …` → `firefox`. Deliberately naive — a command line is not a
 * path, and this only needs to be right often enough to search by.
 */
function executableOf(command: unknown): string {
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
async function featureRows(
  service: SnapshotService | undefined,
  {
    idPrefix,
    subtitle,
    fallbackKeywords,
    navActionId,
  }: {
    idPrefix: string;
    subtitle: string;
    fallbackKeywords: string;
    navActionId: string;
  },
): Promise<ProviderRow[]> {
  const snapshot = await service?.getSnapshot?.();
  const snapshotRecord = isRecord(snapshot) ? snapshot : null;
  const features = recordAt(snapshotRecord, 'features');
  if (!features) return [];

  const rows: ProviderRow[] = [];
  for (const [id, rawFeature] of Object.entries(features)) {
    if (!isRecord(rawFeature)) continue;
    const status = rawFeature.status;
    if (status !== 'warning' && status !== 'error') continue;
    const narrative = textOf(rawFeature.narrative);
    rows.push({
      id: `${idPrefix}:${id}`,
      title: narrative.slice(0, 80) || `Feature #${id}`,
      subtitle: `${subtitle} #${id}`,
      keywords: narrative || `feature ${id} ${fallbackKeywords}`,
      data: { navActionId },
    });
    if (rows.length >= 12) break;
  }
  return rows;
}

export function createSystemProviders({
  monitor,
  systemdAdmin,
  systemHealth,
  firmware,
  linuxWide,
  linuxDeep,
  linuxV3,
  linuxV4,
  linuxV5,
  linuxV6,
  linuxV7,
}: SearchProviderServices = {}): SystemSearchProvider[] {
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
      load: async () => asRecordArray(KNOWN_KERNEL_PARAMS).map(param => ({
        id: textOf(param.key),
        title: textOf(param.key),
        subtitle: textOf(param.label, textOf(param.description)),
        data: { paramKey: param.key, category: param.category, navActionId: OWNING_SCREEN.Kernel }
      }))
    },
    {
      category: 'Processes',
      load: async () => {
        // Already cached and already returns [] on failure — the cheapest of
        // the live sources, and the only one that never shells out.
        const processes = asRecordArray(await monitor?.getProcesses());
        return processes.map(proc => ({
          id: `pid:${String(proc.pid ?? '')}`,
          title: textOf(proc.name, String(proc.pid ?? '')),
          subtitle: `pid ${String(proc.pid ?? '')} · ${finiteNumber(proc.cpu).toFixed(1)}% cpu`,
          // The executable and the pid: the only two things anyone types to
          // find a process. Not the full command line, which is what the title
          // shows — a 400-character firefox invocation contains a subsequence
          // of nearly any query, so matching it made every browser tab an
          // "i2c" hit. Not the subtitle either: i-2-c is a subsequence of
          // "pid 6170 · 2.9% cpu".
          keywords: `${executableOf(proc.name)} ${String(proc.pid ?? '')}`,
          data: { pid: proc.pid, killable: proc.killable === true, navActionId: OWNING_SCREEN.Processes }
        }));
      }
    },
    {
      category: 'Services',
      load: async () => {
        const audit = await systemdAdmin?.getSecurityAudit(SERVICE_LIMIT);
        if (!isRecord(audit)) return [];
        if (audit?.available === false) return [];
        return asRecordArray(audit.services).map(service => ({
          id: textOf(service.unit),
          title: textOf(service.unit),
          subtitle: `exposure ${String(service.exposure ?? '')} · ${String(service.predicate ?? '')}`,
          // Also generated: the unit name is the whole of what people search
          // services by, and it is already the title.
          keywords: textOf(service.unit),
          data: { unit: service.unit, exposure: service.exposure, navActionId: OWNING_SCREEN.Services }
        }));
      }
    },
    {
      category: 'Journal',
      load: async () => {
        const buffer = await systemHealth?.getKernelRingBuffer(JOURNAL_LINES);
        if (!isRecord(buffer)) return [];
        return asRecordArray(buffer.messages).map((message, index) => ({
          // journald lines carry no stable id, and two identical warnings are
          // genuinely two events — so the position is the id.
          id: `journal:${index}`,
          title: textOf(message.line),
          subtitle: textOf(recordAt(message, 'match')?.summary, textOf(message.priority)),
          data: { priority: message.priority ?? 'info', match: message.match ?? null, navActionId: OWNING_SCREEN.Journal }
        }));
      }
    },
    {
      category: 'Firmware',
      load: async () => {
        const payload = await firmware?.getFwupdDevices();
        if (!isRecord(payload)) return [];
        if (payload?.available === false) return [];
        return asRecordArray(payload.devices).map(device => ({
          id: textOf(device.id, textOf(device.name)),
          title: textOf(device.name),
          subtitle: [textOf(device.vendor), device.version ? `v${String(device.version)}` : ''].filter(Boolean).join(' · '),
          data: { deviceId: device.id ?? null, version: device.version ?? null, navActionId: OWNING_SCREEN.Firmware }
        }));
      }
    },
    {
      category: 'Memory',
      load: () => loadMemoryRows(linuxWide, OWNING_SCREEN.Memory),
    },
    {
      category: 'Security',
      load: () => loadSecurityRows(linuxWide, OWNING_SCREEN.Security),
    },
    {
      category: 'Linux-wide',
      load: () => loadLinuxWideRows(linuxWide, OWNING_SCREEN.Codex),
    },
    {
      category: 'Linux Deep',
      load: () =>
        featureRows(linuxDeep, {
          idPrefix: 'linux-deep',
          subtitle: 'Linux Deep',
          fallbackKeywords: '',
          navActionId: OWNING_SCREEN['Linux Deep'],
        }),
    },
    {
      category: 'Linux V3',
      load: () =>
        featureRows(linuxV3, {
          idPrefix: 'linux-v3',
          subtitle: 'Linux V3',
          fallbackKeywords: 'container dns podman luks',
          navActionId: OWNING_SCREEN['Linux V3'],
        }),
    },
    {
      category: 'Linux V4',
      load: () =>
        featureRows(linuxV4, {
          idPrefix: 'linux-v4',
          subtitle: 'Linux V4',
          fallbackKeywords: 'landlock seccomp ptp tls multipath',
          navActionId: OWNING_SCREEN['Linux V4'],
        }),
    },
    {
      category: 'Linux V5',
      load: () =>
        featureRows(linuxV5, {
          idPrefix: 'linux-v5',
          subtitle: 'Linux V5',
          fallbackKeywords: 'lvm bluetooth fido pcie waydroid',
          navActionId: OWNING_SCREEN['Linux V5'],
        }),
    },
    {
      category: 'Linux V6',
      load: () =>
        featureRows(linuxV6, {
          idPrefix: 'linux-v6',
          subtitle: 'Linux V6',
          fallbackKeywords: 'usb thunderbolt bluetooth libinput tablet webcam udev portal clipboard',
          navActionId: OWNING_SCREEN['Linux V6'],
        }),
    },
    {
      category: 'Linux V7',
      load: () =>
        featureRows(linuxV7, {
          idPrefix: 'linux-v7',
          subtitle: 'Linux V7',
          fallbackKeywords: 'strace perf ebpf ftrace cgroup namespace gdb',
          navActionId: OWNING_SCREEN['Linux V7'],
        }),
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
let defaultIndex: SearchIndex | null = null;

export async function getDefaultSearchIndex(): Promise<SearchIndex> {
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
