// Immutable OS & read-only root — features 23–32.

import fs from 'fs/promises';
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export function classifyRootMutability(findmntText = '', mountsText = '') {
  // Prefer the dedicated root findmnt line (TARGET SOURCE FSTYPE OPTIONS).
  // Do not scan the full mount table for "ro" — a read-only /boot would
  // falsely mark a writable root as immutable.
  const lines = String(findmntText || mountsText || '').split('\n').map(l => l.trim()).filter(Boolean);
  const rootLine = lines.find(l => l === '/' || /^\/\s/.test(l) || /^\/\s*\//.test(l))
    ?? lines.find(l => /^\/\s+\S+/.test(l))
    ?? lines[0]
    ?? '';
  // When findmnt -n -o TARGET,SOURCE,FSTYPE,OPTIONS is used, fields are
  // whitespace-separated starting with "/".
  const rootBlob = rootLine || String(findmntText).trim();
  const ro = /(?:^|[\s,])ro(?:[\s,]|$)/.test(rootBlob) && !/(?:^|[\s,])rw(?:[\s,]|$)/.test(rootBlob);
  const overlay = /overlay/i.test(rootBlob);
  const squash = /squashfs/i.test(rootBlob);
  const erofs = /erofs/i.test(rootBlob);
  const composefs = /composefs/i.test(rootBlob);
  const tmpfsRoot = /tmpfs/i.test(rootBlob);

  let level = 'writable';
  if (composefs || (overlay && (squash || erofs || ro))) level = 'immutable-overlay';
  else if (squash || erofs) level = 'readonly-image';
  else if (overlay) level = 'overlay';
  else if (tmpfsRoot && ro) level = 'transient-tmpfs';
  else if (ro) level = 'readonly';

  return {
    level,
    readonly: level !== 'writable',
    overlay,
    squashfs: squash,
    erofs,
    composefs,
    rootLine: rootBlob || null,
  };
}

export function parseOstreeStatus(text = '') {
  const deployments = [];
  let current = null;
  for (const line of String(text).split('\n')) {
    const commit = /Version:\s*(\S+)/i.exec(line)?.[1]
      ?? /Commit:\s*([a-f0-9]+)/i.exec(line)?.[1];
    if (/^\s*\*/.test(line) || /●/.test(line)) {
      current = { raw: line.trim(), commit: commit ?? null, booted: true };
      deployments.push(current);
    } else if (/ostree:|Version:|Deployments/i.test(line) || commit) {
      deployments.push({ raw: line.trim(), commit: commit ?? null, booted: false });
    }
  }
  return {
    deployments: deployments.slice(0, 12),
    booted: deployments.find(d => d.booted) ?? null,
    pending: deployments.find(d => !d.booted) ?? null,
  };
}

export function parseBootctlStatus(text = '') {
  return {
    systemFirmware: /System Firmware:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null,
    currentLoader: /Current Loader:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null,
    bootLoaderEntry: /Boot Loader Entry:\s*(.+)/i.exec(text)?.[1]?.trim() ?? null,
    rawSample: String(text).split('\n').slice(0, 20),
  };
}

export function parseSysextList(text = '') {
  const extensions = [];
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^(NAME|No |HIERARCHY)/i.test(trimmed)) continue;
    const parts = trimmed.split(/\s+/);
    if (parts[0]) extensions.push({ name: parts[0], rest: parts.slice(1).join(' ') });
  }
  return extensions;
}

async function rootMutability() {
  const findmnt = await cmd('findmnt', ['-n', '-o', 'TARGET,SOURCE,FSTYPE,OPTIONS', '/']);
  const mounts = await readSys('/proc/mounts');
  const classification = classifyRootMutability(findmnt ?? '', mounts ?? '');
  return {
    available: true,
    features: {
      23: makeFeature(
        classification.level === 'writable' ? 'info' : 'ok',
        classification,
        `Root mutability: ${classification.level}`,
        classification.level === 'writable'
          ? ['Consider composefs/ostree/erofs for immutable base if targeting locked-down fleets']
          : [],
      ),
    },
  };
}

async function sysextManager() {
  const list = await cmd('systemd-sysext', ['status'], 6_000)
    ?? await cmd('systemd-sysext', ['list'], 6_000);
  const extensions = parseSysextList(list ?? '');
  let dirListing = [];
  for (const dir of ['/etc/extensions', '/run/extensions', '/var/lib/extensions']) {
    try {
      const names = await fs.readdir(dir);
      dirListing.push({ dir, names: names.filter(n => /\.raw$/i.test(n) || n.endsWith('.sysext')) });
    } catch {
      /* skip */
    }
  }
  return {
    available: list != null || dirListing.some(d => d.names.length),
    features: {
      26: makeFeature(
        list != null ? 'ok' : 'info',
        { extensions, dirListing, merge: 'systemd-sysext merge|unmerge' },
        extensions.length || dirListing.some(d => d.names.length)
          ? `systemd-sysext: ${extensions.length} listed; scan dirs for .raw images`
          : 'No active sysext extensions detected',
        [],
      ),
    },
  };
}

async function overlayUpper() {
  const findmnt = await cmd('findmnt', ['-t', 'overlay', '-n', '-o', 'TARGET,SOURCE,OPTIONS']);
  const lines = (findmnt ?? '').split('\n').filter(Boolean);
  const layers = [];
  for (const line of lines.slice(0, 8)) {
    const upper = /upperdir=([^,]+)/.exec(line)?.[1];
    const lower = /lowerdir=([^,]+)/.exec(line)?.[1];
    let upperSize = null;
    if (upper) {
      const du = await cmd('du', ['-sh', upper], 5_000);
      upperSize = du?.trim()?.split(/\s+/)[0] ?? null;
    }
    layers.push({ line: line.slice(0, 200), upper, lower, upperSize });
  }
  return {
    available: lines.length > 0,
    features: {
      28: makeFeature(
        lines.length ? 'ok' : 'info',
        { overlays: layers },
        lines.length
          ? `${lines.length} overlay mount(s); upper sizes sampled where accessible`
          : 'No overlay mounts found',
        lines.length ? ['Reset-to-clean: wipe upperdir only after confirming no needed state'] : [],
      ),
    },
  };
}

async function ostreeInspector() {
  const rpm = await cmd('rpm-ostree', ['status'], 10_000);
  const ostree = rpm ? null : await cmd('ostree', ['admin', 'status'], 8_000);
  const text = rpm ?? ostree ?? '';
  const parsed = parseOstreeStatus(text);
  const bootctl = parseBootctlStatus((await cmd('bootctl', ['status'], 6_000)) ?? '');
  const available = Boolean(text) || bootctl.currentLoader != null;
  return {
    available,
    features: {
      31: makeFeature(
        available ? 'ok' : 'info',
        { bootctl, abHint: 'A/B slots via ostree deployments or bootctl entries' },
        bootctl.bootLoaderEntry
          ? `Boot entry: ${bootctl.bootLoaderEntry}`
          : 'A/B partition status: no ostree/bootctl slot data (classic mutable root?)',
        [],
      ),
      32: makeFeature(
        text ? 'ok' : 'unavailable',
        { ...parsed, tool: rpm ? 'rpm-ostree' : ostree ? 'ostree' : null },
        text
          ? `OSTree/rpm-ostree: ${parsed.deployments.length} deployment line(s)`
          : 'rpm-ostree/ostree not available',
        [],
      ),
    },
  };
}

async function fsverityProbe() {
  const sys = await readSys('/proc/sys/fs/verity/require_signatures');
  const which = await cmd('which', ['fsverity']);
  return {
    available: sys != null || which != null,
    features: {
      30: makeFeature(
        which || sys != null ? 'ok' : 'info',
        {
          requireSignatures: sys,
          fsverityBinary: Boolean(which),
          workflow: ['fsverity enable <file>', 'fsverity sign <file> <key>', 'fsverity measure <file>', 'keyring trust setup'],
        },
        sys != null || which
          ? `fsverity available (require_signatures=${sys ?? 'n/a'})`
          : 'fsverity-utils not detected; kernel may still support CONFIG_FS_VERITY',
        ['Enable fs-verity on critical binaries; load keys into .fs-verity keyring'],
      ),
    },
  };
}

export async function collectImmutableOsIntelligence() {
  try {
    const [root, sysext, overlay, ostree, verity] = await Promise.all([
      rootMutability(),
      sysextManager(),
      overlayUpper(),
      ostreeInspector(),
      fsverityProbe(),
    ]);

    const classification = root.features[23]?.data ?? {};
    const features = {
      ...root.features,
      24: guidanceFeature(
        'info',
        {
          tool: 'mkfs.erofs',
          options: ['-zlz4hc', '-z lz4', '-C4096'],
          compare: 'Size/dedup vs mksquashfs -comp zstd',
        },
        'EROFS image builder: package directory tree with per-file compression (guidance)',
        ['mkfs.erofs -zlz4hc image.erofs /path/to/tree'],
      ),
      25: guidanceFeature(
        'info',
        {
          tools: ['composefs-info', 'fsverity measure'],
          check: 'manifest digest vs content tree',
        },
        'composefs integrity verifier: compare fsverity digests to manifest (guidance)',
        classification.composefs
          ? ['Run composefs-info dump on OS/container images']
          : ['Install composefs tools if using cfs-backed images'],
      ),
      ...sysext.features,
      27: guidanceFeature(
        'info',
        {
          tool: 'systemd-confext',
          goal: 'overlay /etc without mutating base',
          export: 'signed .raw for distribution',
        },
        'systemd-confext builder: conf-only overlay image workflow (guidance)',
        ['Populate tree under confext hierarchy; pack with mkosi/mksquashfs per distro docs'],
      ),
      ...overlay.features,
      29: makeFeature(
        classification.level?.includes('overlay') || classification.level === 'transient-tmpfs' ? 'ok' : 'info',
        {
          survivesReboot: classification.level === 'readonly-image' || classification.level === 'immutable-overlay'
            ? 'lower layer / ostree deployment'
            : 'normal disk writes',
          ephemeral: classification.overlay ? 'upperdir /tmp overlay' : null,
          makePersistent: 'Copy upper files into lower or commit via ostree/rpm-ostree',
        },
        `Transient root advisor: class=${classification.level ?? 'unknown'}`,
        [],
      ),
      ...verity.features,
      ...ostree.features,
    };

    return {
      available: root.available || sysext.available || overlay.available || ostree.available,
      features,
    };
  } catch {
    return emptyCollector();
  }
}
