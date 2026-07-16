// Storage fabrics: NVMe-oF, iSCSI, multipath — features 65–74.

import fs from 'fs/promises';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export function parseMultipathLl(text = '') {
  const devices = [];
  let cur = null;
  let group = null;
  for (const line of String(text).split('\n')) {
    if (/^[a-f0-9]{33,}|^\S+\s+\(\S+\)\s+dm-/i.test(line.trim()) || /^\S+\s+dm-\d+/i.test(line.trim())) {
      cur = { raw: line.trim(), pathGroups: [], wwid: line.trim().split(/\s+/)[0] };
      devices.push(cur);
      group = null;
      continue;
    }
    if (!cur) continue;
    if (/policy|prio=/i.test(line) || /^\s*[-|\\]/.test(line) && /status=/i.test(line)) {
      group = { raw: line.trim(), paths: [] };
      cur.pathGroups.push(group);
      continue;
    }
    if (/\d+:\d+:\d+:\d+/.test(line) || /active|faulty|ready|ghost/i.test(line)) {
      const path = {
        line: line.trim(),
        state: /active|faulty|failed|ready|ghost|offline/i.exec(line)?.[0] ?? null,
      };
      if (group) group.paths.push(path);
      else cur.pathGroups.push({ paths: [path], raw: line.trim() });
    }
  }
  return devices;
}

export function parseNvmeList(text = '') {
  const rows = [];
  for (const line of String(text).split('\n').slice(1)) {
    const cols = line.trim().split(/\s{2,}|\t+/).filter(Boolean);
    if (cols.length < 2) continue;
    rows.push({
      node: cols[0],
      sn: cols[1] ?? null,
      model: cols[2] ?? null,
      namespace: cols[cols.length - 1] ?? null,
      raw: line.trim(),
    });
  }
  return rows;
}

export function parseIscsiSessions(text = '') {
  const sessions = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    const m = /tcp:\s*\[(\d+)\]\s+(\S+),(\d+)\s+(\S+)/i.exec(line)
      ?? /(\S+)\s+(\S+)/.exec(line.trim());
    if (m) {
      sessions.push({
        raw: line.trim(),
        sid: m[1] ?? null,
        target: m[2] ?? m[1] ?? null,
        portal: m[3] ? `${m[2]}:${m[3]}` : null,
        iface: m[4] ?? null,
      });
    }
  }
  return sessions;
}

export function suggestPathSelector(pathStats = []) {
  if (!pathStats.length) return { selector: 'service-time 0', reason: 'default balanced choice' };
  const loads = pathStats.map(p => Number(p.io ?? p.load ?? 0));
  const max = Math.max(...loads, 0);
  const min = Math.min(...loads, 0);
  const skew = max > 0 ? (max - min) / max : 0;
  if (skew > 0.4) {
    return { selector: 'queue-length 0', reason: `Uneven load skew=${skew.toFixed(2)}; prefer queue-length or service-time` };
  }
  return { selector: 'round-robin 0', reason: 'Load relatively even' };
}

export function generateMultipathConfSkeleton(vendor = 'generic') {
  return {
    vendor,
    conf: `defaults {
    user_friendly_names yes
    find_multipaths yes
    path_grouping_policy group_by_prio
    path_selector "service-time 0"
    failback immediate
    no_path_retry queue
}
# devices { device { vendor "${vendor}" product ".*" ... } }
`,
  };
}

async function multipathTopo() {
  const text = await cmd('multipath', ['-ll'], 8_000);
  const devices = parseMultipathLl(text ?? '');
  return {
    available: text != null,
    features: {
      66: makeFeature(
        devices.length ? 'ok' : text != null ? 'info' : 'unavailable',
        { devices },
        text == null
          ? 'multipath not available'
          : devices.length
            ? `DM-Multipath: ${devices.length} map(s)`
            : 'multipath -ll empty (no multipathed LUNs)',
        [],
      ),
    },
  };
}

async function nvmeInspect() {
  const list = await cmd('nvme', ['list'], 8_000);
  const rows = parseNvmeList(list ?? '');
  const discoverHint = await cmd('nvme', ['discover', '--help'], 3_000);
  return {
    available: list != null || discoverHint != null,
    features: {
      65: makeFeature(
        discoverHint != null ? 'ok' : 'info',
        {
          cmd: 'nvme discover -t tcp -a <addr> -s 4420',
          connect: 'nvme connect -t tcp -n <nqn> -a <addr> -s 4420',
          listSample: rows.slice(0, 5),
        },
        discoverHint != null
          ? 'NVMe-oF discoverer ready (nvme CLI present)'
          : 'nvme CLI not available for fabric discovery',
        [],
      ),
      70: makeFeature(
        rows.length ? 'ok' : list != null ? 'info' : 'unavailable',
        { controllers: rows },
        rows.length ? `${rows.length} NVMe namespace/controller row(s)` : 'No local NVMe devices listed',
        [],
      ),
    },
  };
}

async function iscsiHealth() {
  const sessions = parseIscsiSessions((await cmd('iscsiadm', ['-m', 'session'], 6_000)) ?? '');
  let iqn = null;
  try {
    iqn = (await fs.readFile('/etc/iscsi/initiatorname.iscsi', 'utf8')).trim();
  } catch {
    iqn = null;
  }
  const iqnValue = /InitiatorName=(.+)/i.exec(iqn ?? '')?.[1]?.trim() ?? iqn;
  return {
    available: sessions.length > 0 || iqn != null,
    features: {
      68: makeFeature(
        sessions.length ? 'ok' : 'info',
        { sessions },
        sessions.length ? `${sessions.length} iSCSI session(s)` : 'No active iSCSI sessions',
        [],
      ),
      73: makeFeature(
        iqnValue ? 'ok' : 'info',
        {
          initiatorName: iqnValue,
          format: 'iqn.yyyy-mm.reversed.domain:identifier',
          path: '/etc/iscsi/initiatorname.iscsi',
        },
        iqnValue ? `iSCSI IQN: ${iqnValue}` : 'initiatorname.iscsi not found',
        [],
      ),
    },
  };
}

async function iouringNvme() {
  const uname = await cmd('uname', ['-r']);
  const m = /^(\d+)\.(\d+)/.exec(uname ?? '');
  const major = Number(m?.[1] ?? 0);
  const minor = Number(m?.[2] ?? 0);
  const ready = major > 5 || (major === 5 && minor >= 19);
  return {
    available: true,
    features: {
      71: makeFeature(
        ready ? 'ok' : 'warning',
        {
          kernel: uname?.trim() ?? null,
          requires: 'Linux 5.19+ IORING_OP_URING_CMD / NVME_IOCTL_IO64_CMD',
          ready,
        },
        ready
          ? 'Kernel age suggests io_uring NVMe passthrough support possible'
          : 'Kernel may predate io_uring NVMe passthrough (5.19+)',
        [],
      ),
    },
  };
}

async function lioTarget() {
  const targetcli = await cmd('targetcli', ['ls'], 6_000);
  let configfs = false;
  try {
    await fs.access('/sys/kernel/config/target');
    configfs = true;
  } catch {
    configfs = false;
  }
  return {
    available: targetcli != null || configfs,
    features: {
      74: makeFeature(
        targetcli || configfs ? 'ok' : 'info',
        {
          targetcli: targetcli?.slice(0, 800) ?? null,
          configfs,
        },
        targetcli
          ? 'LIO targetcli inventory available'
          : configfs
            ? 'configfs target present; targetcli optional'
            : 'No LIO target configuration detected',
        [],
      ),
    },
  };
}

export async function collectStorageFabricsIntelligence() {
  try {
    const [mp, nvme, iscsi, iouring, lio] = await Promise.all([
      multipathTopo(),
      nvmeInspect(),
      iscsiHealth(),
      iouringNvme(),
      lioTarget(),
    ]);

    const conf = generateMultipathConfSkeleton('NETAPP');
    const selector = suggestPathSelector([{ io: 10 }, { io: 80 }]);

    const features = {
      ...nvme.features,
      ...mp.features,
      67: guidanceFeature(
        'info',
        {
          simulate: ['multipathd remove path <path>', 'observe failover', 'multipathd add path <path>'],
          warning: 'Disruptive on production paths — use maintenance window',
        },
        'Multipath path failover simulator (guidance only; not executed)',
        ['Validate failback policy in multipath.conf before live tests'],
      ),
      ...iscsi.features,
      69: makeFeature(
        'ok',
        conf,
        'multipath.conf generator skeleton ready',
        ['Validate with multipath -v2 after writing conf'],
      ),
      ...iouring.features,
      72: makeFeature(
        'ok',
        { suggestion: selector, sample: 'from synthetic uneven path loads' },
        `Path load-balance optimiser suggests: ${selector.selector}`,
        [selector.reason],
      ),
      ...lio.features,
    };

    return {
      available: mp.available || nvme.available || iscsi.available || lio.available,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
