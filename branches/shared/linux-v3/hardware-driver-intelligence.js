// Hardware / driver intelligence — features 127–136.

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';

export function parseLspciAspm(text) {
  const devices = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^([0-9a-f:.]+)\s+(.+)/i.exec(line.trim());
    if (!match) continue;
    const aspm = /LnkCap:.*ASP[M\s]+(\S+)|LnkCtl:.*ASP[M\s]+(\S+)/i.exec(line);
    devices.push({
      slot: match[1],
      description: match[2].trim(),
      aspm: aspm?.[1] ?? aspm?.[2] ?? null,
    });
  }
  return devices;
}

export function parseLspciLinkSpeed(text) {
  const links = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    const dev = /^([0-9a-f:.]+)\s+(.+)/i.exec(line.trim());
    if (dev) {
      if (current) links.push(current);
      current = { slot: dev[1], description: dev[2].trim(), speed: null, width: null };
    }
    const speed = /LnkSta:\s*Speed\s+(\S+).*Width\s+(\S+)/i.exec(line);
    if (speed && current) {
      current.speed = speed[1];
      current.width = speed[2];
    }
  }
  if (current) links.push(current);
  return links;
}

export function parseModinfoParams(text) {
  const params = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^parm:\s*(\S+):(.+)/.exec(line.trim());
    if (match) params.push({ name: match[1], description: match[2].trim() });
  }
  return params;
}

export function parseUsbAutosuspend(text) {
  const devices = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^Bus\s+(\d+)\s+Device\s+(\d+):\s+ID\s+(\S+)\s+(.+)/i.exec(line.trim());
    if (match) {
      devices.push({
        bus: match[1],
        device: match[2],
        id: match[3],
        name: match[4].trim(),
      });
    }
  }
  return devices;
}

export function parseThunderboltSecurity(text) {
  const level = /security\s*:\s*(\S+)/i.exec(text ?? '')?.[1]
    ?? /Secure mode:\s*(\S+)/i.exec(text ?? '')?.[1];
  const devices = (text ?? '').split('\n').filter(l => /Thunderbolt|domain/i.test(l)).length;
  return { level: level ?? null, deviceLines: devices };
}

export function parseUdevRules(text) {
  const rules = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/SUBSYSTEM|ACTION|KERNEL|ATTR|ENV|RUN|TAG/i.test(trimmed)) {
      rules.push(trimmed.slice(0, 120));
    }
  }
  return rules;
}

export function detectUdevConflicts(rules = []) {
  const byKey = new Map();
  const conflicts = [];
  for (const rule of rules) {
    const key = rule.split(',')[0]?.trim() ?? rule;
    if (byKey.has(key)) conflicts.push({ key, prior: byKey.get(key), duplicate: rule });
    else byKey.set(key, rule);
  }
  return conflicts;
}

export function parseDrmSummary(text) {
  const cards = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /card(\d+).*driver\s+(\S+)/i.exec(line);
    if (match) cards.push({ card: match[1], driver: match[2] });
  }
  return cards;
}

async function readUsbAutosuspendSysfs() {
  const policies = [];
  try {
    const buses = await fs.readdir('/sys/bus/usb/devices');
    for (const dev of buses.slice(0, 48)) {
      const autosuspend = await readSys(path.join('/sys/bus/usb/devices', dev, 'power', 'autosuspend'));
      const control = await readSys(path.join('/sys/bus/usb/devices', dev, 'power', 'control'));
      if (autosuspend != null || control != null) {
        policies.push({ device: dev, autosuspend, control });
      }
    }
  } catch { /* sysfs optional */ }
  return policies;
}

async function pcieAspm() {
  const lspci = await cmd('lspci', ['-vv']);
  const aspm = parseLspciAspm(lspci ?? '');
  const links = parseLspciLinkSpeed(lspci ?? '');
  const policy = await readSys('/sys/module/pcie_aspm/parameters/policy');
  const available = lspci != null;
  const disabled = aspm.filter(d => /disabled|L0s|L1/i.test(d.aspm ?? ''));
  return {
    available,
    features: {
      127: makeFeature(
        policy != null ? 'ok' : 'info',
        { policy, devices: aspm.slice(0, 12) },
        `PCIe ASPM policy: ${policy ?? 'unknown'}`,
        policy === 'default' ? [] : ['ASPM policy affects laptop power vs NVMe/GPU latency'],
      ),
      128: makeFeature(
        links.length ? 'ok' : 'unavailable',
        { links: links.slice(0, 16) },
        `${links.length} PCIe link speed/width entries`,
        disabled.length ? ['Some links show ASPM disabled — check power/performance tradeoff'] : [],
      ),
    },
  };
}

async function moduleAndUsb() {
  const modules = (await readSys('/proc/modules') ?? '').split('\n').slice(0, 8).map(l => l.split(' ')[0]).filter(Boolean);
  const sampleMod = modules[0] ?? 'nvme';
  const modinfo = parseModinfoParams(await cmd('modinfo', [sampleMod]) ?? '');
  const lsusb = parseUsbAutosuspend(await cmd('lsusb') ?? '');
  const usbPolicies = await readUsbAutosuspendSysfs();
  const available = modules.length > 0 || lsusb.length > 0;
  const aggressiveUsb = usbPolicies.filter(p => p.autosuspend === '2' || p.control === 'auto');
  return {
    available,
    features: {
      129: makeFeature(
        modinfo.length ? 'ok' : 'info',
        { module: sampleMod, params: modinfo.slice(0, 16) },
        `${modinfo.length} tunable params on ${sampleMod}`,
        modinfo.length ? ['Review modinfo params before performance tuning'] : [],
      ),
      130: makeFeature(
        usbPolicies.length ? 'ok' : 'info',
        { devices: lsusb.slice(0, 12), policies: usbPolicies.slice(0, 12) },
        `${lsusb.length} USB devices; ${aggressiveUsb.length} with autosuspend`,
        aggressiveUsb.length ? ['USB autosuspend can add input/audio wake latency'] : [],
      ),
    },
  };
}

async function thunderboltUdev() {
  const bolt = parseThunderboltSecurity(await cmd('boltctl', ['list']) ?? '');
  const udevText = await cmd('sh', ['-c', 'grep -rh "" /etc/udev/rules.d 2>/dev/null | head -200']);
  const rules = parseUdevRules(udevText ?? '');
  const conflicts = detectUdevConflicts(rules);
  const available = bolt.level != null || rules.length > 0;
  return {
    available,
    features: {
      131: makeFeature(
        bolt.level != null ? 'ok' : 'unavailable',
        bolt,
        bolt.level ? `Thunderbolt security: ${bolt.level}` : 'Thunderbolt status unavailable',
        bolt.level === 'none' ? ['Enable Thunderbolt authorization for untrusted docks'] : [],
      ),
      132: makeFeature(
        conflicts.length ? 'warning' : 'ok',
        { ruleCount: rules.length, conflicts: conflicts.slice(0, 8) },
        conflicts.length ? `${conflicts.length} potential udev rule overlaps` : `${rules.length} udev rules sampled`,
        conflicts.length ? ['Deduplicate overlapping udev rules to avoid race delays'] : [],
      ),
    },
  };
}

async function drmRngFirmware() {
  const drm = parseDrmSummary(await cmd('lsmod') ?? '');
  let renderNodes = [];
  try {
    renderNodes = (await fs.readdir('/dev/dri')).filter(n => n.startsWith('render'));
  } catch { /* optional */ }
  const rng = await readSys('/proc/sys/kernel/random/entropy_avail');
  const rngQuality = await readSys('/sys/class/hwmon/hwmon0/name');
  const available = drm.length > 0 || rng != null;
  const lowEntropy = Number.parseInt(rng ?? '', 10) < 256;
  return {
    available,
    features: {
      133: makeFeature(
        drm.length ? 'ok' : 'info',
        { cards: drm },
        `${drm.length} DRM driver(s) loaded`,
        [],
      ),
      134: makeFeature(
        renderNodes.length ? 'ok' : 'info',
        { renderNodes },
        renderNodes.length ? `${renderNodes.length} DRM render node(s)` : 'No render nodes — GPU compute may be unavailable',
        [],
      ),
      135: makeFeature(
        rng != null ? (lowEntropy ? 'warning' : 'ok') : 'unavailable',
        { entropy_avail: rng, hwmon: rngQuality },
        rng != null ? `entropy_avail=${rng}` : 'Hardware RNG status unknown',
        lowEntropy ? ['Entropy pool low — check rngd/hwrng and blocking /dev/random consumers'] : [],
      ),
      136: makeFeature(
        'info',
        { firmwareHint: 'modinfo <driver> | grep firmware; dmesg | grep -i firmware' },
        'Driver firmware dependency hint',
        ['Verify firmware files exist in /lib/firmware for WiFi/GPU/NVMe'],
      ),
    },
  };
}

export async function collectHardwareDriverIntelligence() {
  const parts = await Promise.all([
    pcieAspm(),
    moduleAndUsb(),
    thunderboltUdev(),
    drmRngFirmware(),
  ]);
  const features = {};
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(features, p.features);
  }
  return { available, features };
}