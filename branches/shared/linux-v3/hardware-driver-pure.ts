// Hardware / driver intelligence — features 127–136.
// Pure + shared decls (async collectors live in hardware-driver-intelligence.ts).

import fs from 'fs/promises';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

export interface PciAspmRow { readonly slot: string; readonly description: string; readonly aspm: string | null }
export interface PciLinkRow { readonly slot: string; readonly description: string; speed: string | null; width: string | null }

export function parseLspciAspm(text: unknown): PciAspmRow[] {
  const devices: PciAspmRow[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^([0-9a-f:.]+)\s+(.+)/i.exec(line.trim());
    if (!match) continue;
    const aspm = /LnkCap:.*ASP[M\s]+(\S+)|LnkCtl:.*ASP[M\s]+(\S+)/i.exec(line);
    devices.push({
      slot: match[1] ?? '',
      description: (match[2] ?? '').trim(),
      aspm: aspm?.[1] ?? aspm?.[2] ?? null,
    });
  }
  return devices;
}

export function parseLspciLinkSpeed(text: unknown): PciLinkRow[] {
  const links: PciLinkRow[] = [];
  let current: PciLinkRow | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const dev = /^([0-9a-f:.]+)\s+(.+)/i.exec(line.trim());
    if (dev) {
      if (current) links.push(current);
      current = { slot: dev[1] ?? '', description: (dev[2] ?? '').trim(), speed: null, width: null };
    }
    const speed = /LnkSta:\s*Speed\s+(\S+).*Width\s+(\S+)/i.exec(line);
    if (speed && current) {
      current.speed = speed[1] ?? null;
      current.width = speed[2] ?? null;
    }
  }
  if (current) links.push(current);
  return links;
}

export function parseModinfoParams(text: unknown) {
  const params: Array<{ name: string; description: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^parm:\s*(\S+):(.+)/.exec(line.trim());
    if (match) params.push({ name: match[1] ?? '', description: (match[2] ?? '').trim() });
  }
  return params;
}

export function parseUsbAutosuspend(text: unknown) {
  const devices: Array<{ bus: string; device: string; id: string; name: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /^Bus\s+(\d+)\s+Device\s+(\d+):\s+ID\s+(\S+)\s+(.+)/i.exec(line.trim());
    if (match) {
      devices.push({
        bus: match[1] ?? '',
        device: match[2] ?? '',
        id: match[3] ?? '',
        name: (match[4] ?? '').trim(),
      });
    }
  }
  return devices;
}

export function parseThunderboltSecurity(text: unknown) {
  const raw = String(text ?? '');
  const level = /security\s*:\s*(\S+)/i.exec(raw)?.[1]
    ?? /Secure mode:\s*(\S+)/i.exec(raw)?.[1];
  const devices = raw.split('\n').filter(l => /Thunderbolt|domain/i.test(l)).length;
  return { level: level ?? null, deviceLines: devices };
}

export function parseUdevRules(text: unknown): string[] {
  const rules: string[] = [];
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/SUBSYSTEM|ACTION|KERNEL|ATTR|ENV|RUN|TAG/i.test(trimmed)) {
      rules.push(trimmed.slice(0, 120));
    }
  }
  return rules;
}

export function detectUdevConflicts(rules: readonly string[] = []) {
  const byKey = new Map<string, string>();
  const conflicts: Array<{ key: string; prior: string; duplicate: string }> = [];
  for (const rule of rules) {
    const key = rule.split(',')[0]?.trim() ?? rule;
    const prior = byKey.get(key);
    if (prior !== undefined) conflicts.push({ key, prior, duplicate: rule });
    else byKey.set(key, rule);
  }
  return conflicts;
}

export function parseDrmSummary(text: unknown) {
  const cards: Array<{ card: string; driver: string }> = [];
  for (const line of String(text ?? '').split('\n')) {
    const match = /card(\d+).*driver\s+(\S+)/i.exec(line);
    if (match) cards.push({ card: match[1] ?? '', driver: match[2] ?? '' });
  }
  return cards;
}

