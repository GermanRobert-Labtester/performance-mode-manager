// Guided typed 5-step first-run wizard.

import os from 'os';
import fs from 'fs/promises';
import { execFile } from '../exec.js';
import systemSnapshots from '../snapshots/system-snapshot-service.js';
import { resolveNamedProfile } from './named-profiles.js';
import { cloneJsonRecord, type JsonRecord } from '../safe-json.js';

const WIZARD_STATE_FILE = `${os.homedir()}/.config/performance-mode-manager/wizard-complete.json`;

const CONFLICT_TOOLS = ['tlp', 'auto-cpufreq', 'earlyoom', 'thermald', 'tuned', 'power-profiles-daemon'];

export async function detectHardware() {
  const cpus = os.cpus();
  return {
    cpuModel: cpus[0]?.model ?? 'unknown',
    cores: cpus.length,
    ramGb: Math.round(os.totalmem() / (1024 ** 3)),
    platform: os.platform(),
    arch: os.arch(),
  };
}

export interface WizardAnswers { readonly workload?: 'laptop' | 'desktop' | 'audio' | 'server'; readonly risk?: string }

export async function detectConflicts() {
  const found: Array<{ tool: string; status: 'active' | 'installed' }> = [];
  for (const tool of CONFLICT_TOOLS) {
    try {
      await execFile('systemctl', ['is-active', `${tool}.service`], { timeout: 3000 });
      found.push({ tool, status: 'active' });
    } catch {
      try {
        await execFile('which', [tool], { timeout: 2000 });
        found.push({ tool, status: 'installed' });
      } catch {
        // not present
      }
    }
  }
  return found;
}

export async function captureBaselineMetrics() {
  let bootTimeMs = null;
  const psi: Record<'cpu' | 'memory' | 'io', number | null> = { cpu: null, memory: null, io: null };
  const thermalIdle = null;
  try {
    const { stdout } = await execFile('systemd-analyze', [], { timeout: 5000 });
    const m = /= ([\d.]+)s/.exec(stdout);
    bootTimeMs = m ? Math.round(Number(m[1]) * 1000) : null;
  } catch { /* ignore */ }
  for (const res of ['cpu', 'memory', 'io'] as const) {
    try {
      const raw = await fs.readFile(`/proc/pressure/${res}`, 'utf8');
      const hit = /some avg10=([\d.]+)/.exec(raw);
      psi[res] = hit ? Number(hit[1]) : null;
    } catch { /* ignore */ }
  }
  return { bootTimeMs, psi, thermalIdle, capturedAt: Date.now() };
}

export function recommendProfile({ workload, risk }: Required<WizardAnswers>) {
  const map: Readonly<Record<Required<WizardAnswers>['workload'], string>> = {
    laptop: 'battery-save',
    desktop: risk === 'aggressive' ? 'gaming' : 'battery-save',
    audio: 'audio-production',
    server: 'compile-farm',
  };
  const id = map[workload] ?? 'battery-save';
  return resolveNamedProfile(id);
}

export async function runWizardSteps(answers: WizardAnswers = {}) {
  const hardware = await detectHardware();
  const conflicts = await detectConflicts();
  const baseline = await captureBaselineMetrics();
  const profile = recommendProfile({
    workload: answers.workload ?? 'laptop',
    risk: answers.risk ?? 'conservative',
  });

  const result = {
    completedAt: Date.now(),
    hardware,
    workload: answers.workload ?? 'laptop',
    risk: answers.risk ?? 'conservative',
    conflicts,
    baseline,
    recommendedProfile: profile?.id ?? 'balanced',
    conservativeDefaults: true,
    silentChanges: false,
    baselineSnapshotId: '',
  };

  const snapshot = await systemSnapshots.capture({ label: 'initial-baseline' });
  result.baselineSnapshotId = snapshot.id;

  await fs.mkdir(`${os.homedir()}/.config/performance-mode-manager`, { recursive: true });
  await fs.writeFile(WIZARD_STATE_FILE, JSON.stringify(result, null, 2));
  return result;
}

export async function isWizardComplete(): Promise<boolean> {
  try {
    await fs.access(WIZARD_STATE_FILE);
    return true;
  } catch {
    return false;
  }
}

export async function loadWizardResult(): Promise<JsonRecord | null> {
  try {
    const raw = await fs.readFile(WIZARD_STATE_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return cloneJsonRecord(parsed);
  } catch {
    return null;
  }
}

export default { runWizardSteps, isWizardComplete, loadWizardResult, detectHardware, detectConflicts };
