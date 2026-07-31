// Immutable OS & read-only root — features 23–32.
// Pure + shared decls (async collectors live in immutable-os-intelligence.ts).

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

  const imageRoot = squash || erofs;
  const overlayOnImage = overlay && (imageRoot || ro);
  let level = 'writable';
  if (composefs || overlayOnImage) level = 'immutable-overlay';
  else if (imageRoot) level = 'readonly-image';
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

