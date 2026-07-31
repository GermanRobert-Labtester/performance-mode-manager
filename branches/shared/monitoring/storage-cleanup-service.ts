import path from 'path';
import os from 'os';
import { commandAvailable, execFileAsync } from '../exec.js';
import {
  buildCleanupPlan,
  parseDuOutput,
  CLEANUP_ACTIONS,
  isCleanupActionId,
  type CleanupActionId,
  type CleanupCandidate,
  type DuUsage,
} from './storage-cleanup-intelligence.js';

export interface PrivilegedCleanupRunner {
  runPrivileged(
    command: string,
    args: string[],
  ): Promise<{ success?: boolean; stderr?: unknown }>;
}

export interface CleanupExecutionOptions {
  authSession?: PrivilegedCleanupRunner | null;
}

export type CleanupExecutionResult =
  | { success: true; actionId: CleanupActionId }
  | { success: false; error: string };

async function duDir(dir: string): Promise<DuUsage> {
  try {
    const { stdout } = await execFileAsync('du', ['-sb', dir], { timeout: 30_000 });
    return parseDuOutput(stdout, dir);
  } catch {
    return { label: dir, bytes: 0, available: false };
  }
}

function outputText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return String(value ?? '');
}

function commandError(value: unknown, fallback: string): string {
  const message = outputText(value).trim();
  return message || fallback;
}

function parseSizeToBytes(size: string): number {
  const match = /(\d+(?:\.\d+)?)([KMG]?B?)/i.exec(size);
  const amount = match?.[1];
  if (!amount) return 0;
  const n = Number.parseFloat(amount);
  const unit = (match[2] ?? 'B').toUpperCase();
  if (unit.startsWith('G')) return n * 1024 ** 3;
  if (unit.startsWith('M')) return n * 1024 ** 2;
  if (unit.startsWith('K')) return n * 1024;
  return n;
}

async function collectFlatpakCandidates(): Promise<CleanupCandidate[]> {
  if (!await commandAvailable('flatpak')) return [];
  try {
    const { stdout } = await execFileAsync('flatpak', ['list', '--unused', '--columns=application'], { timeout: 15_000 });
    const count = outputText(stdout).split('\n').filter(Boolean).length;
    if (count <= 0) return [];
    return [{ id: 'flatpak-unused', label: `Unused Flatpak runtimes (${count})`, bytes: count * 200 * 1024 * 1024, estimated: true }];
  } catch {
    return [];
  }
}

async function collectCacheCandidates(home: string): Promise<CleanupCandidate[]> {
  const cacheDirs = [path.join(home, '.cache'), '/var/cache/dnf', '/var/cache/apt/archives'];
  const candidates: CleanupCandidate[] = [];
  for (const dir of cacheDirs) {
    const stat = await duDir(dir).catch(() => null);
    if (stat && stat.bytes > 50 * 1024 * 1024) {
      candidates.push({
        id: dir.includes('dnf') ? 'dnf-cache' : 'package-cache',
        label: `Package/cache: ${dir}`,
        bytes: stat.bytes,
      });
    }
  }
  return candidates;
}

async function collectJournalCandidate(): Promise<CleanupCandidate | null> {
  try {
    const journal = await execFileAsync('journalctl', ['--disk-usage'], { timeout: 10_000 });
    const match = /(\d+(?:\.\d+)?)([MG])/.exec(outputText(journal.stdout));
    const amount = match?.[1];
    if (!amount) return null;
    const mult = match[2] === 'G' ? 1024 ** 3 : 1024 ** 2;
    const bytes = Number.parseFloat(amount) * mult;
    if (bytes <= 500 * 1024 * 1024) return null;
    return { id: 'journal-vacuum', label: 'Stale journal logs', bytes: bytes - 500 * 1024 * 1024 };
  } catch {
    return null;
  }
}

async function collectDockerCandidate(): Promise<CleanupCandidate | null> {
  if (!await commandAvailable('docker')) return null;
  try {
    const { stdout } = await execFileAsync('docker', ['system', 'df', '--format', '{{.Size}}'], { timeout: 15_000 });
    const total = outputText(stdout).split('\n').filter(Boolean).reduce((sum, size) => sum + parseSizeToBytes(size), 0);
    if (total <= 100 * 1024 * 1024) return null;
    return { id: 'docker-prune', label: 'Docker images/volumes', bytes: Math.round(total * 0.4), estimated: true };
  } catch {
    return null;
  }
}

async function collectLutrisCandidate(home: string): Promise<CleanupCandidate | null> {
  const lutris = await duDir(path.join(home, '.cache/lutris'));
  if (lutris.bytes <= 100 * 1024 * 1024) return null;
  return { id: 'lutris-cache', label: 'Lutris installer cache', bytes: lutris.bytes };
}

async function collectKernelCandidate(): Promise<CleanupCandidate | null> {
  try {
    const kernels = await execFileAsync('rpm', ['-q', 'kernel'], { timeout: 10_000 }).catch(() => ({ stdout: '' }));
    const count = outputText(kernels.stdout).split('\n').filter((line) => line.startsWith('kernel-')).length;
    if (count <= 3) return null;
    return {
      id: 'old-kernels',
      label: `Old kernel images (${count} installed)`,
      bytes: (count - 2) * 80 * 1024 * 1024,
      estimated: true,
    };
  } catch {
    return null;
  }
}

export class StorageCleanupService {
  async scan(): Promise<{
    timestamp: number;
    plan: ReturnType<typeof buildCleanupPlan>;
    actions: typeof CLEANUP_ACTIONS;
  }> {
    const timestamp = Date.now();
    const home = os.homedir();
    const candidates: CleanupCandidate[] = [
      ...(await collectFlatpakCandidates()),
      ...(await collectCacheCandidates(home)),
    ];
    const journal = await collectJournalCandidate();
    if (journal) candidates.push(journal);
    const docker = await collectDockerCandidate();
    if (docker) candidates.push(docker);
    const lutris = await collectLutrisCandidate(home);
    if (lutris) candidates.push(lutris);
    const kernels = await collectKernelCandidate();
    if (kernels) candidates.push(kernels);

    return {
      timestamp,
      plan: buildCleanupPlan(candidates),
      actions: CLEANUP_ACTIONS,
    };
  }

  async executeCleanup(
    actionId: unknown,
    options: CleanupExecutionOptions = {},
  ): Promise<CleanupExecutionResult> {
    const { authSession = null } = options;
    if (!isCleanupActionId(actionId)) {
      return { success: false, error: 'Action not available or requires manual steps' };
    }
    const action = CLEANUP_ACTIONS[actionId];
    if (!action?.command) return { success: false, error: 'Action not available or requires manual steps' };
    const [command, ...args] = action.command;
    try {
      if (authSession) {
        const result = await authSession.runPrivileged(command, args);
        if (result.success !== true) {
          return { success: false, error: commandError(result.stderr, 'Privileged cleanup failed') };
        }
      } else {
        await execFileAsync(command, args, { timeout: 120_000 });
      }
      return { success: true, actionId };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export default new StorageCleanupService();
