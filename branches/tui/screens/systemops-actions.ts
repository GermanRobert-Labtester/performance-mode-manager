// Action handlers for System Ops screen.
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import systemdHardening from '../../shared/tuning/systemd-hardening-service.js';
import cronMigration from '../../shared/tuning/cron-migration-service.js';
import etcConfig from '../../shared/tuning/etc-config-service.js';
import dracutTuning from '../../shared/tuning/dracut-tuning-service.js';
import kernelTuning from '../../shared/monitoring/kernel-tuning-service.js';
import { failureText, resultField } from './result-text.js';

async function withAuth(host, run: () => Promise<void>): Promise<void> {
  const auth = await sensitiveAuth.authenticate();
  if (auth.ok) await run();
  await host.delay(1200);
}

async function commitEtc(host): Promise<void> {
  await withAuth(host, async () => {
    const result = await etcConfig.commitEtcSnapshot('tui', sensitiveAuth);
    if (result.success) host.showSuccess(`Etc snapshot: ${result.copied} files`);
    else host.showError(failureText(result, 'Commit failed'));
  });
}

async function applyDracut(host): Promise<void> {
  await withAuth(host, async () => {
    const result = await dracutTuning.applyOptimizedConf(sensitiveAuth);
    if (result.success) host.showSuccess(`Dracut config: ${result.omitCount} modules omitted`);
    else host.showError(result.error || 'Failed');
  });
}

async function regenInitramfs(host): Promise<void> {
  await withAuth(host, async () => {
    const result = await dracutTuning.regenerateInitramfs(sensitiveAuth);
    if (result.success) host.showSuccess(`Initramfs regen for ${result.kernel}`);
    else host.showError(result.error || 'Failed');
  });
}

async function runKconfigTune(host): Promise<void> {
  const result = await kernelTuning.runKconfigTuneStep('tui-kconfig-tune');
  host.showSuccess(`Kconfig tune score ${result.run?.score ?? '—'} · next ${result.plan?.next?.key ?? ''}`);
  await host.delay(1200);
}

async function hardenUnit(host, answer: string, security: Array<{ unit: string }>): Promise<void> {
  const idx = Number.parseInt(answer.slice(1), 10) - 1;
  const unit = security[idx]?.unit;
  if (!unit) {
    await host.delay(1200);
    return;
  }
  await withAuth(host, async () => {
    const result = await systemdHardening.applyOverride(unit, sensitiveAuth);
    if (result.success) host.showSuccess(`Hardening drop-in: ${resultField(result, 'path')}`);
    else host.showError(failureText(result, 'Failed'));
  });
}

async function migrateCron(host, answer: string, cron: Array<{ id?: string }>): Promise<void> {
  const idx = Number.parseInt(answer.slice(1), 10) - 1;
  const entry = cron[idx];
  if (!entry) {
    await host.delay(1200);
    return;
  }
  await withAuth(host, async () => {
    const result = await cronMigration.applyMigration(entry.id, sensitiveAuth);
    if (result.success) host.showSuccess(`Migrated to ${resultField(result, 'timerPath')}`);
    else host.showError(failureText(result, 'Failed'));
  });
}

type OpsCtx = {
  security: Array<{ unit: string }>;
  cron: Array<{ id?: string }>;
};

const SIMPLE_OPS: Record<string, (host) => Promise<void>> = {
  c: commitEtc,
  d: applyDracut,
  i: regenInitramfs,
  t: runKconfigTune,
};

export async function handleSystemOpsAction(host, answer: string, ctx: OpsCtx): Promise<void> {
  if (answer === 'r') return;
  const simple = SIMPLE_OPS[answer];
  if (simple) {
    await simple(host);
    return;
  }
  if (answer.startsWith('h')) {
    await hardenUnit(host, answer, ctx.security);
    return;
  }
  if (answer.startsWith('m')) {
    await migrateCron(host, answer, ctx.cron);
  }
}
