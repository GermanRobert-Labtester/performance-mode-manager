// Typed recovery playbook engine — static data with no parser dependency.

export type PlaybookAction =
  | 'show_diff'
  | 'offer_rollback'
  | 'run_verify'
  | 'suggest'
  | 'snapper_undo'
  | 'retry';

export interface PlaybookStep {
  readonly action: PlaybookAction;
  readonly snapshotPair?: readonly [string, string];
  readonly target?: string;
  readonly afterRollback?: boolean;
  readonly afterReboot?: boolean;
  readonly text?: string;
  readonly description?: string;
  readonly maxAttempts?: number;
  readonly backoffMs?: number;
}

export interface RecoveryPlaybook {
  readonly id: string;
  readonly triggerConditions: readonly string[];
  readonly title: string;
  readonly steps: readonly PlaybookStep[];
}

export type PlaybookHandler = (step: PlaybookStep, playbook: RecoveryPlaybook) => unknown | Promise<unknown>;
export type PlaybookHandlers = Partial<Record<PlaybookAction, PlaybookHandler>>;

export const PLAYBOOKS: readonly RecoveryPlaybook[] = Object.freeze([
  {
    id: 'grub_boot_failure',
    triggerConditions: ['deferred_verify_failed', 'boot_time_regression_>20%'],
    title: 'GRUB Change Caused Boot Regression',
    steps: [
      { action: 'show_diff', snapshotPair: ['pre_grub_change', 'current'] },
      { action: 'offer_rollback', target: 'grub_cmdline' },
      { action: 'run_verify', afterRollback: true },
      { action: 'suggest', text: 'Consider applying kernel parameters one at a time' },
    ],
  },
  {
    id: 'zram_oom',
    triggerConditions: ['oom_kill_process', 'psi_memory_critical'],
    title: 'Zram Tuning Triggered Memory Pressure',
    steps: [
      { action: 'offer_rollback', target: 'vm.swappiness' },
      { action: 'suggest', text: 'Reduce zram fraction or increase swap' },
      { action: 'run_verify', afterRollback: true },
    ],
  },
  {
    id: 'systemd_unit_crash',
    triggerConditions: ['service_failed', 'verification_failed'],
    title: 'Systemd Unit Failed After Change',
    steps: [
      { action: 'offer_rollback', target: 'service_state' },
      { action: 'suggest', text: 'Check journalctl -u <unit> for dependency errors' },
    ],
  },
  {
    id: 'audio_dropout',
    triggerConditions: ['side_effect_audio', 'power_save_change'],
    title: 'Audio Dropout After Power Saving',
    steps: [
      { action: 'offer_rollback', target: 'audio_power' },
      { action: 'suggest', text: 'Use Audio Production profile instead' },
    ],
  },
  {
    id: 'amdgpu_display_failure',
    triggerConditions: ['amdgpu_reset', 'display_mode_failure'],
    title: 'Display Issue After AMDGPU Parameter',
    steps: [
      { action: 'offer_rollback', target: 'grub_cmdline' },
      { action: 'show_diff', snapshotPair: ['pre_gpu_change', 'current'] },
      { action: 'suggest', text: 'Update amdgpu firmware and kernel together' },
    ],
  },
  {
    id: 'permission_denied_sysctl',
    triggerConditions: ['permission_denied', 'sysctl_write'],
    title: 'Sysctl Write Permission Denied',
    steps: [
      { action: 'suggest', text: 'Retry with pkexec or run TUI with sudo' },
      { action: 'offer_rollback', target: 'sysctl' },
    ],
  },
  {
    id: 'network_sysctl_rejected',
    triggerConditions: ['value_out_of_range', 'network_sysctl'],
    title: 'Network Sysctl Rejected by Kernel',
    steps: [
      { action: 'suggest', text: 'Use network profile tuner for staged changes' },
      { action: 'offer_rollback', target: 'net.core' },
    ],
  },
  {
    id: 'epp_thermal_spike',
    triggerConditions: ['thermal_critical', 'set_epp'],
    title: 'EPP Change Correlated with Thermal Spike',
    steps: [
      { action: 'offer_rollback', target: 'epp' },
      { action: 'suggest', text: 'Set EPP to balance_power and monitor thermals' },
    ],
  },
  {
    id: 'io_scheduler_revert',
    triggerConditions: ['verification_failed', 'applyIoScheduler'],
    title: 'I/O Scheduler Change Did Not Stick',
    steps: [
      { action: 'offer_rollback', target: 'io_scheduler' },
      { action: 'run_verify', afterRollback: true },
    ],
  },
  {
    id: 'cgroup_limit_oom',
    triggerConditions: ['oom_kill_process', 'setCgroupLimits'],
    title: 'Cgroup Limit Too Aggressive',
    steps: [
      { action: 'offer_rollback', target: 'cgroup' },
      { action: 'suggest', text: 'Increase memoryMb or cpuCores gradually' },
    ],
  },
  {
    id: 'conflict_tlp',
    triggerConditions: ['conflict_detected', 'tlp'],
    title: 'TLP Conflict Detected',
    steps: [
      { action: 'suggest', text: 'Disable TLP CPU governor plugin or stop TLP service' },
      { action: 'show_diff', snapshotPair: ['before_conflict', 'current'] },
    ],
  },
  {
    id: 'conflict_auto_cpufreq',
    triggerConditions: ['conflict_detected', 'auto-cpufreq'],
    title: 'auto-cpufreq Conflict',
    steps: [
      { action: 'suggest', text: 'Stop auto-cpufreq before applying Codex governor changes' },
    ],
  },
  {
    id: 'dracut_rebuild_pending',
    triggerConditions: ['deferred_verify_pending', 'dracut'],
    title: 'Dracut Rebuild Awaiting Reboot Verification',
    steps: [
      { action: 'run_verify', afterReboot: true },
      { action: 'suggest', text: 'Reboot when convenient; deferred verifier runs after 60s' },
    ],
  },
  {
    id: 'snapper_undo_offer',
    triggerConditions: ['catastrophic_failure', 'snapper_available'],
    title: 'Filesystem Rollback via Snapper',
    steps: [
      { action: 'snapper_undo', description: 'Atomic btrfs undo for pre/post pair' },
      { action: 'run_verify', afterRollback: true },
    ],
  },
  {
    id: 'transient_retry',
    triggerConditions: ['transient_failure'],
    title: 'Transient Failure — Retry',
    steps: [
      { action: 'retry', maxAttempts: 3, backoffMs: 500 },
      { action: 'run_verify', afterRollback: false },
    ],
  },
]);

export function matchPlaybooks(signals: readonly string[] = []): RecoveryPlaybook[] {
  const set = new Set(signals);
  return PLAYBOOKS.filter(pb =>
    pb.triggerConditions.some(cond => set.has(cond) || signals.some(s => cond.includes(s)))
  );
}

export async function executePlaybook(playbook: RecoveryPlaybook | undefined, handlers: PlaybookHandlers = {}) {
  if (!playbook) throw new TypeError('Recovery playbook is required');
  const results: Array<
    | { readonly step: PlaybookStep; readonly skipped: true }
    | { readonly step: PlaybookStep; readonly result: unknown }
  > = [];
  for (const step of playbook.steps) {
    const fn = handlers[step.action];
    if (!fn) {
      results.push({ step, skipped: true });
      continue;
    }
    results.push({ step, result: await fn(step, playbook) });
  }
  return { playbook: playbook.id, results };
}

export default { PLAYBOOKS, matchPlaybooks, executePlaybook };
