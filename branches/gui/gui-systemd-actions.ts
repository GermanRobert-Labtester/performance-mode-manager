// Systemd / system-ops command dispatch for SystemdView.
import { isJsonObject } from '../shared/safe-json.js';
import { finiteNumberOrNull, textValue } from './renderer-contracts.js';
import { t } from './i18n.js';
import {
  mutationResult,
  parseServiceDetail,
  parseSystemdCommand,
  type MutationResult,
} from './gui-systemd-parse.js';
import type { SystemOpsSnapshot, SystemdViewOptions } from './gui-systemd-parse.js';

type SystemdCommand = NonNullable<ReturnType<typeof parseSystemdCommand>>;

export type SystemdActionHost = {
  options: SystemdViewOptions;
  data: SystemOpsSnapshot | null;
  filterCategory: string;
  notifyResult(result: MutationResult, successMessage: string): void;
  render(): void;
  refresh(): Promise<void>;
};

async function filterCategory(host: SystemdActionHost, command: SystemdCommand): Promise<void> {
  if (command.action !== 'filter-category') return;
  host.filterCategory = command.category;
  host.render();
}

async function inspectUnit(host: SystemdActionHost, command: SystemdCommand): Promise<void> {
  if (command.action !== 'inspect-unit' || !host.data) return;
  host.data.unitDetail = parseServiceDetail(await host.options.getServiceSecurityDetail(command.unit));
  host.render();
}

async function commitEtc(host: SystemdActionHost): Promise<void> {
  const result = mutationResult(await host.options.commitEtcConfig('gui-snapshot'));
  host.notifyResult(result, t('sysEtcCommitted'));
  if (result.success) await host.refresh();
}

async function harden(host: SystemdActionHost, command: SystemdCommand): Promise<void> {
  if (command.action !== 'harden') return;
  host.notifyResult(mutationResult(await host.options.applyHardening(command.unit)), t('sysHardenApplied'));
}

async function migrateCron(host: SystemdActionHost, command: SystemdCommand): Promise<void> {
  if (command.action !== 'migrate-cron') return;
  const result = mutationResult(await host.options.migrateCron(command.id));
  host.notifyResult(result, t('sysCronMigrated'));
  if (result.success) await host.refresh();
}

async function applyDracut(host: SystemdActionHost): Promise<void> {
  const result = mutationResult(await host.options.applyDracutOptimized());
  host.notifyResult(result, t('sysDracutApplied'));
  if (result.success) await host.refresh();
}

async function regenInitrd(host: SystemdActionHost): Promise<void> {
  host.notifyResult(mutationResult(await host.options.regenerateInitramfs()), t('sysInitrdRegen'));
}

async function kconfigTune(host: SystemdActionHost): Promise<void> {
  const raw = await host.options.runKconfigTuneStep();
  const run = isJsonObject(raw) && isJsonObject(raw.run) ? raw.run : null;
  const score = run ? finiteNumberOrNull(run.score) : null;
  if (!run) {
    host.options.notify?.(isJsonObject(raw) ? textValue(raw.error) ?? t('sysActionFailed') : t('sysActionFailed'), 'error');
    return;
  }
  host.options.notify?.(t('sysKconfigTuneDone', { score: score ?? '—' }), 'success');
  await host.refresh();
}

async function applyScheduler(host: SystemdActionHost, command: SystemdCommand): Promise<void> {
  if (command.action !== 'sched-default') return;
  const result = mutationResult(await host.options.applySchedulerTunable(command.key, command.value));
  host.notifyResult(result, t('sysSchedApplied'));
  if (result.success) await host.refresh();
}

type Handler = (host: SystemdActionHost, command: SystemdCommand) => Promise<void>;

const HANDLERS: Readonly<Record<string, Handler>> = {
  'filter-category': filterCategory,
  'inspect-unit': inspectUnit,
  'commit-etc': (host) => commitEtc(host),
  harden,
  'migrate-cron': migrateCron,
  'apply-dracut': (host) => applyDracut(host),
  'regen-initrd': (host) => regenInitrd(host),
  'kconfig-tune': (host) => kconfigTune(host),
  'sched-default': applyScheduler,
};

export async function dispatchSystemdCommand(
  host: SystemdActionHost,
  command: SystemdCommand,
): Promise<void> {
  const handler = HANDLERS[command.action];
  if (handler) await handler(host, command);
}
