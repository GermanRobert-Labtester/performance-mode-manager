// Config drift snapshot for Codex diagnostics.

import fs from 'fs/promises';
import path from 'path';
import { parseSysctlFile, type SysctlFileEntry } from '../monitoring/config-intelligence.js';
import {
  buildDriftTimeline, buildSysctlProvenanceMap, classifySysctlDrift, diffSysctlBaseline,
  parseEtckeeperLog, parseEtckeeperStatus, parseGitDiffStat, parseSysctlOutput,
  type GitDiffStat,
} from './config-drift-intelligence.js';

type CmdFn = (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') output[key] = item;
  }
  return output;
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export async function collectConfigDriftSnapshot(opts: {
  readonly cmd: CmdFn;
  readonly sysctlBaselineFile: string;
}) {
  const etckeeperDir = '/var/lib/etckeeper';
  const gitLog = await opts.cmd('git', ['-C', etckeeperDir, 'log', '--oneline', '-n', '20']);
  const commits = parseEtckeeperLog(gitLog ?? '');
  const diffByHash: Record<string, GitDiffStat[]> = {};
  for (const commit of commits.slice(0, 5)) {
    const diff = await opts.cmd('git', ['-C', etckeeperDir, 'show', '--stat', '--oneline', commit.hash]);
    diffByHash[commit.hash] = parseGitDiffStat(diff ?? '');
  }
  const timeline = buildDriftTimeline(commits, diffByHash);
  const statusText = await opts.cmd('git', ['-C', etckeeperDir, 'status', '--porcelain']);
  const uncommitted = parseEtckeeperStatus(statusText ?? '');
  const etckeeperAvailable = Boolean(gitLog) || uncommitted.total > 0;

  let baseline: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(opts.sysctlBaselineFile, 'utf8'));
    baseline = isRecord(parsed) ? parsed : {};
  } catch { /* no baseline */ }
  const currentText = await opts.cmd('sysctl', ['-a']);
  const current = parseSysctlOutput(currentText ?? '');

  const sysctlFiles = ['/etc/sysctl.conf'];
  for (const entry of await listDir('/etc/sysctl.d')) {
    if (entry.endsWith('.conf')) sysctlFiles.push(path.join('/etc/sysctl.d', entry));
  }
  const fileEntries: SysctlFileEntry[] = [];
  for (const filePath of sysctlFiles) {
    const text = await fs.readFile(filePath, 'utf8').catch(() => '');
    fileEntries.push(...parseSysctlFile(text, filePath));
  }
  const provenance = buildSysctlProvenanceMap(fileEntries);
  const knownKeys = new Set<string>(Array.isArray(baseline.knownKeys)
    ? baseline.knownKeys.filter((key): key is string => typeof key === 'string')
    : []);
  const baselineValues = stringRecord(isRecord(baseline.values) ? baseline.values : baseline);
  const changed = diffSysctlBaseline(baselineValues, current, knownKeys, provenance);
  const drift = classifySysctlDrift(changed);

  return {
    etckeeper: { available: etckeeperAvailable, timeline, uncommitted },
    sysctl: {
      baselineExists: Object.keys(baselineValues).length > 0,
      changed,
      drift,
      provenanceCount: Object.keys(provenance).length,
    },
  };
}
